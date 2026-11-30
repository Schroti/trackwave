// Talks to a deemix web UI (bambanah/deemix) the same way its own frontend does: a session cookie,
// login via ARL, then addToQueue/getQueue. deemix keeps one Deezer login per session, so this
// module holds a single session for the whole Trackwave server.

import { setSetting } from '../db/syncStore.js'
import { resolveSetting, type SettingSource } from '../settingValue.js'

const DEEMIX_REQUEST_TIMEOUT_MS = 15_000
const URL_SETTING = 'deemix.url'
const ARL_SETTING = 'deemix.arl'

export type DeemixSettingSource = SettingSource

interface DeemixConfig {
  url: string
  urlSource: DeemixSettingSource
  // Optional when deemix runs with DEEMIX_SINGLE_USER and already has a stored login.
  arl: string
  arlSource: DeemixSettingSource
}

function getDeemixConfig(): DeemixConfig {
  const url = resolveSetting(URL_SETTING, process.env.DEEMIX_URL)
  const arl = resolveSetting(ARL_SETTING, process.env.DEEMIX_ARL)

  return {
    url: url.value.replace(/\/+$/, ''),
    urlSource: url.source,
    arl: arl.value,
    arlSource: arl.source,
  }
}

export interface DeemixSettings {
  url: string
  urlSource: DeemixSettingSource
  arlSet: boolean
  arlSource: DeemixSettingSource
  // Last characters only, so the UI can tell which ARL is stored without exposing it.
  arlHint: string | null
}

export function getDeemixSettings(): DeemixSettings {
  const config = getDeemixConfig()

  return {
    url: config.url,
    urlSource: config.urlSource,
    arlSet: Boolean(config.arl),
    arlSource: config.arlSource,
    arlHint: config.arl ? config.arl.slice(-4) : null,
  }
}

// undefined keeps a value, null (or an empty string) removes the saved value again.
export function updateDeemixSettings(update: { url?: string | null; arl?: string | null }): void {
  if (update.url !== undefined) {
    setSetting(URL_SETTING, update.url?.trim() || null)
  }

  if (update.arl !== undefined) {
    setSetting(ARL_SETTING, update.arl?.trim() || null)
  }

  resetDeemixSession()
}

export type DeemixDownloadStatus = 'inQueue' | 'downloading' | 'completed' | 'withErrors' | 'failed'

export interface DeemixQueueItem {
  uuid: string
  type: string
  id: string
  status: DeemixDownloadStatus
  progress: number
  downloaded: number
  failed: number
  size: number
  // Folder deemix wrote the release to, as seen inside the deemix container.
  albumPath?: string
}

export interface DeemixConnectionStatus {
  configured: boolean
  reachable: boolean
  loggedIn: boolean
  userName?: string
  error?: string
}

interface DeemixConnectResponse {
  autologin?: boolean
  currentUser?: { name?: string }
  singleUser?: { arl?: string | null }
}

interface DeemixLoginResponse {
  status: number
  user?: { name?: string }
}

interface DeemixAddToQueueResponse {
  result: boolean
  errid?: string
}

type RawDeemixQueueItem = Partial<Omit<DeemixQueueItem, 'id' | 'albumPath'>> & {
  id?: string | number
  files?: Array<{ albumPath?: string; path?: string }>
}

interface DeemixQueueResponse {
  queue?: Record<string, RawDeemixQueueItem>
  current?: RawDeemixQueueItem
}

interface DeemixSettingsResponse {
  settings?: { downloadLocation?: string }
}

// deemix answered, but the login itself didn't work (as opposed to deemix being unreachable).
class DeemixLoginError extends Error {}

// deemix LoginStatus: 1 = success, 2 = already logged in.
const LOGIN_OK_STATUSES = new Set([1, 2])

let sessionCookie: string | null = null
let isLoggedIn = false
let loggedInUserName: string | null = null
let loginPromise: Promise<void> | null = null

// The ARL stored for deemix (settings or env), also used to change the user's Deezer playlists.
export function getDeemixArl(): string {
  return getDeemixConfig().arl
}

export function isDeemixConfigured(): boolean {
  return Boolean(getDeemixConfig().url)
}

// Drops the current session so the next request logs in again with the current URL/ARL.
export function resetDeemixSession(): void {
  sessionCookie = null
  isLoggedIn = false
  loggedInUserName = null
}

async function deemixRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)

  if (sessionCookie) {
    headers.set('Cookie', sessionCookie)
  }

  const response = await fetch(`${getDeemixConfig().url}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(DEEMIX_REQUEST_TIMEOUT_MS),
  })

  const setCookie = response.headers.getSetCookie()[0]

  if (setCookie) {
    sessionCookie = setCookie.split(';')[0]
  }

  if (!response.ok) {
    throw new Error(`deemix error ${response.status} on ${path}`)
  }

  return (await response.json()) as T
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return deemixRequest<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function login(): Promise<void> {
  const connect = await deemixRequest<DeemixConnectResponse>('/api/connect')

  if (connect.autologin === false) {
    isLoggedIn = true
    loggedInUserName = connect.currentUser?.name ?? loggedInUserName
    return
  }

  const arl = getDeemixConfig().arl || connect.singleUser?.arl

  if (!arl) {
    throw new DeemixLoginError('deemix is not logged in: set an ARL in the settings or run deemix with DEEMIX_SINGLE_USER=true.')
  }

  const result = await postJson<DeemixLoginResponse>('/api/loginArl', { arl })

  if (!LOGIN_OK_STATUSES.has(result.status)) {
    throw new DeemixLoginError(`deemix login failed (status ${result.status}), check the ARL.`)
  }

  isLoggedIn = true
  loggedInUserName = result.user?.name ?? null
}

// Concurrent callers share one login attempt instead of racing for the session.
async function ensureLoggedIn(force = false): Promise<void> {
  if (force) {
    resetDeemixSession()
  }

  if (isLoggedIn) {
    return
  }

  if (!loginPromise) {
    loginPromise = login().finally(() => {
      loginPromise = null
    })
  }

  await loginPromise
}

export async function addToDeemixQueue(url: string): Promise<void> {
  if (!isDeemixConfigured()) {
    throw new Error('deemix is not configured (set its URL in the settings).')
  }

  await ensureLoggedIn()
  let result = await postJson<DeemixAddToQueueResponse>('/api/addToQueue', { url })

  // deemix keeps sessions in memory, so after a deemix restart our cookie is unknown again.
  if (!result.result && result.errid === 'NotLoggedIn') {
    await ensureLoggedIn(true)
    result = await postJson<DeemixAddToQueueResponse>('/api/addToQueue', { url })
  }

  if (!result.result) {
    throw new Error(`deemix could not queue ${url}: ${result.errid ?? 'unknown error'}`)
  }
}

// Every file of a release shares its album folder (multi-disc releases add "CD n" below it).
function getAlbumPath(raw: RawDeemixQueueItem): string | undefined {
  const [file] = raw.files ?? []
  return file?.albumPath || (file?.path ? file.path.slice(0, file.path.lastIndexOf('/')) : undefined)
}

function toQueueItem(raw: RawDeemixQueueItem): DeemixQueueItem | null {
  if (!raw.uuid || raw.id === undefined || !raw.status) {
    return null
  }

  return {
    uuid: raw.uuid,
    type: String(raw.type ?? ''),
    id: String(raw.id),
    status: raw.status,
    progress: Number(raw.progress ?? 0),
    downloaded: Number(raw.downloaded ?? 0),
    failed: Number(raw.failed ?? 0),
    size: Number(raw.size ?? 0),
    albumPath: getAlbumPath(raw),
  }
}

export function deemixQueueKey(type: 'album' | 'track', id: string): string {
  return `${type}:${id}`
}

// Keyed by deemixQueueKey; the item currently downloading carries the live progress.
async function getDeemixQueue(): Promise<Map<string, DeemixQueueItem>> {
  const response = await deemixRequest<DeemixQueueResponse>('/api/getQueue')
  const items = new Map<string, DeemixQueueItem>()

  for (const raw of Object.values(response.queue ?? {})) {
    const item = toQueueItem(raw)

    if (item) {
      items.set(`${item.type}:${item.id}`, item)
    }
  }

  const current = response.current ? toQueueItem(response.current) : null

  if (current) {
    items.set(`${current.type}:${current.id}`, { ...current, status: 'downloading' })
  }

  return items
}

// Loads the queue as part of the check, so an unreachable deemix shows up even with a cached login.
export async function getDeemixState(): Promise<{
  connection: DeemixConnectionStatus
  queue: Map<string, DeemixQueueItem>
}> {
  if (!isDeemixConfigured()) {
    return { connection: { configured: false, reachable: false, loggedIn: false }, queue: new Map() }
  }

  try {
    await ensureLoggedIn()
    const queue = await getDeemixQueue()

    return {
      connection: { configured: true, reachable: true, loggedIn: true, userName: loggedInUserName ?? undefined },
      queue,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown deemix error'
    const reachable = error instanceof DeemixLoginError

    // Start over with a fresh session next time, e.g. after deemix was restarted.
    isLoggedIn = false

    return { connection: { configured: true, reachable, loggedIn: false, error: message }, queue: new Map() }
  }
}

export interface DeemixPlaylist {
  id: string
  title: string
  trackCount: number
  pictureUrl: string | null
}

export interface DeemixPlaylistTrack {
  id: string
  title: string
  albumId: string
}

interface RawDeemixPlaylist {
  id?: string | number
  title?: string
  nb_tracks?: string | number
  picture_medium?: string
}

interface RawDeemixTracklist {
  tracks?: Array<{ id?: string | number; title?: string; type?: string; album?: { id?: string | number } }>
}

// deemix answers with an error (or an empty answer) when its session lost the Deezer login, e.g. after
// a deemix restart; one forced login and retry covers that.
async function withDeemixLogin<T>(request: () => Promise<T>, isLoggedOut: (result: T) => boolean): Promise<T> {
  if (!isDeemixConfigured()) {
    throw new Error('deemix is not configured (set its URL in the settings).')
  }

  await ensureLoggedIn()

  try {
    const result = await request()

    if (!isLoggedOut(result)) {
      return result
    }
  } catch {
    // retried below with a fresh login
  }

  await ensureLoggedIn(true)
  return request()
}

// The playlists of the Deezer account deemix is logged in with, private ones included.
export async function getDeemixUserPlaylists(): Promise<DeemixPlaylist[]> {
  const response = await withDeemixLogin(
    () => deemixRequest<RawDeemixPlaylist[] | { error?: string }>('/api/getUserPlaylists'),
    (result) => !Array.isArray(result),
  )

  if (!Array.isArray(response)) {
    throw new Error(`deemix could not list the playlists: ${response.error ?? 'unknown error'}`)
  }

  return response
    .filter((playlist) => playlist.id !== undefined)
    .map((playlist) => ({
      id: String(playlist.id),
      title: playlist.title ?? String(playlist.id),
      trackCount: Number(playlist.nb_tracks ?? 0),
      pictureUrl: playlist.picture_medium || null,
    }))
}

// All tracks of a playlist, read through deemix's Deezer login so private playlists work too.
export async function getDeemixPlaylistTracks(playlistId: string): Promise<DeemixPlaylistTrack[]> {
  const params = new URLSearchParams({ id: playlistId, type: 'playlist' })
  const response = await withDeemixLogin(
    () => deemixRequest<RawDeemixTracklist>(`/api/getTracklist?${params.toString()}`),
    (result) => !Array.isArray(result.tracks),
  )

  if (!Array.isArray(response.tracks)) {
    throw new Error(`deemix could not read playlist ${playlistId}.`)
  }

  // Own uploads have negative ids and no Deezer release, so there is nothing to download for them.
  return response.tracks
    .filter((track) => track.type !== 'disc_separator' && Number(track.id) > 0 && track.album?.id)
    .map((track) => ({ id: String(track.id), title: track.title ?? '', albumId: String(track.album!.id) }))
}

// deemix's own download folder, so album paths can be translated to another container's mounts.
export async function getDeemixDownloadLocation(): Promise<string> {
  const response = await deemixRequest<DeemixSettingsResponse>('/api/getSettings')
  const location = response.settings?.downloadLocation?.trim()

  if (!location) {
    throw new Error('deemix did not report its download folder.')
  }

  return location.replace(/\/+$/, '') || '/'
}
