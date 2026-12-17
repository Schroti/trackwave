// Reads the listening history from Maloja's native API (/apis/mlj_1). Reading needs no API key.
// Artists come as plain names; there are no MusicBrainz or Deezer ids in Maloja.

import { getMalojaPassword, getMalojaUrl } from '../weekly/settings.js'

// The all-time track chart of a large history takes a few seconds to build.
const REQUEST_TIMEOUT_MS = 60_000

export interface MalojaArtistCount {
  artist: string
  scrobbles: number
}

export interface MalojaTrackCount {
  artists: string[]
  title: string
  album: string | null
  scrobbles: number
}

interface MalojaListResponse<T> {
  status?: string
  list?: T[]
  error?: { desc?: string }
}

interface MalojaArtistEntry {
  artist?: string
  scrobbles?: number
}

interface MalojaTrackEntry {
  scrobbles?: number
  track_id?: number
  track?: {
    artists?: string[]
    title?: string
    album?: { albumtitle?: string; artists?: string[] } | null
  }
}

export function isMalojaConfigured(): boolean {
  return Boolean(getMalojaUrl())
}

async function malojaRequest<T>(endpoint: string, params: Record<string, string> = {}): Promise<T[]> {
  const url = getMalojaUrl()

  if (!url) {
    throw new Error('Maloja is not set up.')
  }

  const query = new URLSearchParams(params).toString()
  const response = await fetch(`${url}/apis/mlj_1/${endpoint}${query ? `?${query}` : ''}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`Maloja error ${response.status} on ${endpoint}`)
  }

  const body = (await response.json()) as MalojaListResponse<T>

  if (body.status !== 'ok' || !Array.isArray(body.list)) {
    throw new Error(body.error?.desc ?? `Maloja request ${endpoint} failed`)
  }

  return body.list
}

// Maloja's own time range syntax: YYYY/MM/DD.
function formatMalojaDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`
}

// sinceDays: only scrobbles of the last that many days; omitted means all time.
export async function getMalojaTopArtists(sinceDays?: number): Promise<MalojaArtistCount[]> {
  const params: Record<string, string> = {}

  if (sinceDays) {
    params.since = formatMalojaDate(new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000))
  }

  const list = await malojaRequest<MalojaArtistEntry>('charts/artists', params)

  return list
    .filter((entry) => entry.artist)
    .map((entry) => ({ artist: entry.artist!, scrobbles: Number(entry.scrobbles ?? 0) }))
}

export async function getMalojaTopTracks(sinceDays?: number): Promise<MalojaTrackCount[]> {
  const params: Record<string, string> = {}

  if (sinceDays) {
    params.since = formatMalojaDate(new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000))
  }

  const list = await malojaRequest<MalojaTrackEntry>('charts/tracks', params)

  return list
    .filter((entry) => entry.track?.title && entry.track.artists?.length)
    .map((entry) => ({
      artists: entry.track!.artists!,
      title: entry.track!.title!,
      album: entry.track!.album?.albumtitle ?? null,
      scrobbles: Number(entry.scrobbles ?? 0),
    }))
}

// With Maloja's ids, for editing. A track belongs to at most one album in Maloja.
export interface MalojaTrack {
  id: number
  title: string
  artists: string[]
  album: { title: string; artists: string[] } | null
  scrobbles: number
}

export interface MalojaAlbum {
  id: number
  title: string
  artists: string[]
  scrobbles: number
}

interface MalojaAlbumEntry {
  scrobbles?: number
  album_id?: number
  album?: { albumtitle?: string; artists?: string[] }
}

export async function getMalojaTracks(): Promise<MalojaTrack[]> {
  const list = await malojaRequest<MalojaTrackEntry>('charts/tracks')

  return list
    .filter((entry) => typeof entry.track_id === 'number' && entry.track?.title && entry.track.artists?.length)
    .map((entry) => {
      const album = entry.track!.album

      return {
        id: entry.track_id!,
        title: entry.track!.title!,
        artists: entry.track!.artists!,
        album: album?.albumtitle ? { title: album.albumtitle, artists: album.artists ?? [] } : null,
        scrobbles: Number(entry.scrobbles ?? 0),
      }
    })
}

export async function getMalojaAlbums(): Promise<MalojaAlbum[]> {
  const list = await malojaRequest<MalojaAlbumEntry>('charts/albums')

  return list
    .filter((entry) => typeof entry.album_id === 'number' && entry.album?.albumtitle)
    .map((entry) => ({
      id: entry.album_id!,
      title: entry.album!.albumtitle!,
      artists: entry.album!.artists ?? [],
      scrobbles: Number(entry.scrobbles ?? 0),
    }))
}

// Editing needs a logged-in session: Maloja's API keys only cover scrobbling.
let session: { url: string; cookie: string } | null = null

export function isMalojaEditable(): boolean {
  return Boolean(getMalojaUrl() && getMalojaPassword())
}

export function forgetMalojaSession(): void {
  session = null
}

async function malojaLogin(url: string, password = getMalojaPassword()): Promise<string> {
  if (!password) {
    throw new Error('Set the Maloja password in the settings to edit Maloja.')
  }

  // Maloja runs its login in single-user mode, so the user name is ignored.
  const response = await fetch(`${url}/auth/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: 'admin', password }),
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await response.json().catch(() => ({}))) as { token?: string; cookie_name?: string }

  if (!response.ok || !body.token || !body.cookie_name) {
    throw new Error(response.status === 403 ? 'Maloja rejected the password.' : `Maloja login failed (${response.status}).`)
  }

  return `${body.cookie_name}=${body.token}`
}

// Maloja answers like this when a rename would clash with an album it already has.
export class MalojaConflictError extends Error {}

// Maloja rebuilds its caches after every edit and its SQLite database can stay locked meanwhile;
// requests then fail with a bare 500 after 30 seconds. Edits are spaced out and retried.
const EDIT_SPACING_MS = 400
const EDIT_RETRY_DELAYS_MS = [5_000, 15_000]
let lastEditAt = 0

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function malojaEditRequest(endpoint: string, payload: Record<string, unknown>, attempt = 0, relogin = true): Promise<void> {
  const url = getMalojaUrl()

  if (!url) {
    throw new Error('Maloja is not set up.')
  }

  if (!session || session.url !== url) {
    session = { url, cookie: await malojaLogin(url) }
  }

  await wait(Math.max(0, lastEditAt + EDIT_SPACING_MS - Date.now()))
  lastEditAt = Date.now()

  const response = await fetch(`${url}/apis/mlj_1/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: session.cookie },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const body = (await response.json().catch(() => ({}))) as { status?: string; error?: { desc?: string } | string }
  const desc = typeof body.error === 'string' ? body.error : body.error?.desc

  // The session expired: log in again once.
  if (response.status === 403 && relogin) {
    session = null
    return malojaEditRequest(endpoint, payload, attempt, false)
  }

  if (response.status >= 500 && !desc && attempt < EDIT_RETRY_DELAYS_MS.length) {
    await wait(EDIT_RETRY_DELAYS_MS[attempt])
    return malojaEditRequest(endpoint, payload, attempt + 1, relogin)
  }

  if (!response.ok || body.status === 'failure' || body.status === 'error') {
    const message = desc ?? `Maloja error ${response.status} on ${endpoint}`
    throw /already exists/i.test(message) ? new MalojaConflictError(message) : new Error(message)
  }
}

// Moves tracks onto an album; their scrobbles then count for that album.
export async function associateMalojaTracksToAlbum(albumId: number, trackIds: number[]): Promise<void> {
  await malojaEditRequest('associate_tracks_to_album', { target_id: albumId, source_ids: trackIds })
}

// Folds the scrobbles of the source tracks into the target track.
export async function mergeMalojaTracks(targetId: number, sourceIds: number[]): Promise<void> {
  await malojaEditRequest('merge_tracks', { target_id: targetId, source_ids: sourceIds })
}

// Moves all tracks of the source albums onto the target album; Maloja drops the empty sources.
export async function mergeMalojaAlbums(targetId: number, sourceIds: number[]): Promise<void> {
  await malojaEditRequest('merge_albums', { target_id: targetId, source_ids: sourceIds })
}

export async function renameMalojaAlbum(albumId: number, title: string): Promise<void> {
  await malojaEditRequest('edit_album', { id: albumId, albumtitle: title })
}

// Checks a password before it is stored; throws with Maloja's answer when it doesn't work.
export async function verifyMalojaPassword(url: string, password: string): Promise<void> {
  const cookie = await malojaLogin(url.replace(/\/+$/, ''), password)
  session = { url: url.replace(/\/+$/, ''), cookie }
}

export interface MalojaStatus {
  configured: boolean
  reachable: boolean
  version?: string
  error?: string
  // Whether Trackwave can edit Maloja: logged in, no password stored, or the login failed.
  login?: 'ok' | 'missing' | 'rejected' | 'failed'
  loginError?: string
}

async function getLoginState(url: string): Promise<Pick<MalojaStatus, 'login' | 'loginError'>> {
  if (!getMalojaPassword()) {
    return { login: 'missing' }
  }

  // An existing session was made with the stored password; Maloja keeps sessions for a long time.
  if (session?.url === url) {
    return { login: 'ok' }
  }

  try {
    session = { url, cookie: await malojaLogin(url) }
    return { login: 'ok' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Maloja login failed.'
    return { login: /rejected/i.test(message) ? 'rejected' : 'failed', loginError: message }
  }
}

export async function getMalojaStatus(): Promise<MalojaStatus> {
  const url = getMalojaUrl()

  if (!url) {
    return { configured: false, reachable: false }
  }

  try {
    const response = await fetch(`${url}/apis/mlj_1/serverinfo`, { signal: AbortSignal.timeout(10_000) })

    if (!response.ok) {
      throw new Error(`Maloja error ${response.status}`)
    }

    const body = (await response.json()) as { versionstring?: string }
    return { configured: true, reachable: true, version: body.versionstring, ...(await getLoginState(url)) }
  } catch (error) {
    return { configured: true, reachable: false, error: error instanceof Error ? error.message : 'Maloja unreachable' }
  }
}
