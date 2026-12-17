// Reads the Navidrome library through its Subsonic API, so release cards can show what is already
// in the library, and starts a scan after beets imported something new.

import { createHash, randomBytes } from 'node:crypto'
import { setSetting } from '../db/syncStore.js'
import { resolveSetting, type SettingSource } from '../settingValue.js'

const URL_SETTING = 'navidrome.url'
const USER_SETTING = 'navidrome.user'
const PASSWORD_SETTING = 'navidrome.password'
const REQUEST_TIMEOUT_MS = 15_000
const ALBUM_PAGE_SIZE = 500
const ALBUM_INDEX_TTL_MS = Number(process.env.NAVIDROME_ALBUM_INDEX_TTL_MS ?? 10 * 60 * 1000)
const SCAN_STATUS_POLL_MS = 3_000
// A full rescan of a large library can take a while; past this the album list is reloaded anyway.
const SCAN_WAIT_MAX_MS = 15 * 60 * 1000

export interface NavidromeSettings {
  url: string
  urlSource: SettingSource
  user: string
  userSource: SettingSource
  passwordSet: boolean
  passwordSource: SettingSource
}

export interface NavidromeConnectionStatus {
  configured: boolean
  reachable: boolean
  albumCount?: number
  error?: string
}

export interface LibraryAlbum {
  id: string
  name: string
  artist: string
  // Each credited album artist on its own; only filled by Navidrome versions with OpenSubsonic.
  artists: string[]
  songCount: number
  mbid: string | null
  // OpenSubsonic release types as tagged by beets (e.g. "album", "single", "ep"); empty when untagged.
  releaseTypes: string[]
}

export interface LibrarySong {
  id: string
  title: string
  artist: string
  artists: string[]
  albumId: string
  album: string
}

interface SubsonicSong {
  id: string
  title?: string
  artist?: string
  artists?: Array<{ name?: string }>
  albumId?: string
  album?: string
}

interface SubsonicAlbum {
  id: string
  name?: string
  artist?: string
  artists?: Array<{ name?: string }>
  songCount?: number
  musicBrainzId?: string
  releaseTypes?: string[]
}

interface SubsonicResponse {
  'subsonic-response'?: {
    status: 'ok' | 'failed'
    error?: { code: number; message: string }
    albumList2?: { album?: SubsonicAlbum[] }
    searchResult3?: { song?: SubsonicSong[] }
    scanStatus?: { scanning?: boolean }
  }
}

let albumIndex: { albums: LibraryAlbum[]; loadedAt: number } | null = null
let albumIndexPromise: Promise<LibraryAlbum[]> | null = null
let songIndex: { songs: LibrarySong[]; loadedAt: number } | null = null
let songIndexPromise: Promise<LibrarySong[]> | null = null

function dropIndexes(): void {
  albumIndex = null
  songIndex = null
}

function getNavidromeConfig() {
  const url = resolveSetting(URL_SETTING, process.env.NAVIDROME_URL)
  const user = resolveSetting(USER_SETTING, process.env.NAVIDROME_USER)
  const password = resolveSetting(PASSWORD_SETTING, process.env.NAVIDROME_PASSWORD)

  return { url: { ...url, value: url.value.replace(/\/+$/, '') }, user, password }
}

// The password is write-only: only whether one is stored is returned.
export function getNavidromeSettings(): NavidromeSettings {
  const { url, user, password } = getNavidromeConfig()

  return {
    url: url.value,
    urlSource: url.source,
    user: user.value,
    userSource: user.source,
    passwordSet: Boolean(password.value),
    passwordSource: password.source,
  }
}

// undefined keeps a value, null (or an empty string) removes the saved value again.
export function updateNavidromeSettings(update: { url?: string | null; user?: string | null; password?: string | null }): void {
  if (update.url !== undefined) {
    setSetting(URL_SETTING, update.url?.trim() || null)
  }

  if (update.user !== undefined) {
    setSetting(USER_SETTING, update.user?.trim() || null)
  }

  if (update.password !== undefined) {
    setSetting(PASSWORD_SETTING, update.password || null)
  }

  dropIndexes()
}

export function isNavidromeConfigured(): boolean {
  const { url, user, password } = getNavidromeConfig()
  return Boolean(url.value && user.value && password.value)
}

// Subsonic token auth: md5(password + salt), so the password itself never goes over the wire.
async function subsonicRequest(endpoint: string, params: Record<string, string | number> = {}) {
  const { url, user, password } = getNavidromeConfig()
  const salt = randomBytes(8).toString('hex')
  const query = new URLSearchParams({
    u: user.value,
    t: createHash('md5').update(password.value + salt).digest('hex'),
    s: salt,
    v: '1.16.1',
    c: 'trackwave',
    f: 'json',
    ...Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])),
  })

  const response = await fetch(`${url.value}/rest/${endpoint}?${query.toString()}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`Navidrome error ${response.status} on ${endpoint}`)
  }

  const body = ((await response.json()) as SubsonicResponse)['subsonic-response']

  if (!body || body.status !== 'ok') {
    throw new Error(body?.error?.message ?? `Navidrome request ${endpoint} failed`)
  }

  return body
}

async function loadAlbums(): Promise<LibraryAlbum[]> {
  const albums: LibraryAlbum[] = []

  for (let offset = 0; ; offset += ALBUM_PAGE_SIZE) {
    const body = await subsonicRequest('getAlbumList2', {
      type: 'alphabeticalByName',
      size: ALBUM_PAGE_SIZE,
      offset,
    })
    const page = body.albumList2?.album ?? []

    albums.push(
      ...page.map((album) => ({
        id: album.id,
        name: album.name ?? '',
        artist: album.artist ?? '',
        artists: (album.artists ?? []).map((entry) => entry.name ?? '').filter(Boolean),
        songCount: Number(album.songCount ?? 0),
        mbid: album.musicBrainzId || null,
        releaseTypes: (album.releaseTypes ?? []).map((type) => type.toLowerCase()).filter(Boolean),
      })),
    )

    if (page.length < ALBUM_PAGE_SIZE) {
      return albums
    }
  }
}

// Cached for a few minutes; concurrent callers share one load.
export async function getLibraryAlbums(): Promise<LibraryAlbum[]> {
  if (albumIndex && Date.now() - albumIndex.loadedAt < ALBUM_INDEX_TTL_MS) {
    return albumIndex.albums
  }

  albumIndexPromise ??= loadAlbums()
    .then((albums) => {
      albumIndex = { albums, loadedAt: Date.now() }
      return albums
    })
    .finally(() => {
      albumIndexPromise = null
    })

  return albumIndexPromise
}

// search3 with the query "" lists every song, page by page.
async function loadSongs(): Promise<LibrarySong[]> {
  const songs: LibrarySong[] = []

  for (let offset = 0; ; offset += ALBUM_PAGE_SIZE) {
    const body = await subsonicRequest('search3', {
      query: '""',
      artistCount: 0,
      albumCount: 0,
      songCount: ALBUM_PAGE_SIZE,
      songOffset: offset,
    })
    const page = body.searchResult3?.song ?? []

    songs.push(
      ...page.map((song) => ({
        id: song.id,
        title: song.title ?? '',
        artist: song.artist ?? '',
        artists: (song.artists ?? []).map((entry) => entry.name ?? '').filter(Boolean),
        albumId: song.albumId ?? '',
        album: song.album ?? '',
      })),
    )

    if (page.length < ALBUM_PAGE_SIZE) {
      return songs
    }
  }
}

// Same caching as the album list; both are dropped together.
export async function getLibrarySongs(): Promise<LibrarySong[]> {
  if (songIndex && Date.now() - songIndex.loadedAt < ALBUM_INDEX_TTL_MS) {
    return songIndex.songs
  }

  songIndexPromise ??= loadSongs()
    .then((songs) => {
      songIndex = { songs, loadedAt: Date.now() }
      return songs
    })
    .finally(() => {
      songIndexPromise = null
    })

  return songIndexPromise
}

// A single, going by the release type beets tagged; untagged albums count as one up to 3 songs.
export function isSingleAlbum(album: LibraryAlbum): boolean {
  return album.releaseTypes.length ? album.releaseTypes.includes('single') : album.songCount <= 3
}

export function forgetLibraryIndex(): void {
  dropIndexes()
}

export async function getNavidromeStatus(): Promise<NavidromeConnectionStatus> {
  if (!isNavidromeConfigured()) {
    return { configured: false, reachable: false }
  }

  try {
    dropIndexes()
    const albums = await getLibraryAlbums()
    return { configured: true, reachable: true, albumCount: albums.length }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown Navidrome error'
    return { configured: true, reachable: false, error: message }
  }
}

// Picks up freshly imported files right away instead of at the next scheduled scan.
export async function startNavidromeScan(): Promise<void> {
  if (!isNavidromeConfigured()) {
    return
  }

  const body = await subsonicRequest('startScan')

  if (body.scanStatus?.scanning === false) {
    dropIndexes()
    return
  }

  void dropAlbumIndexAfterScan()
}

// The album list is only reloaded once Navidrome has the new files, not on a fixed delay.
async function dropAlbumIndexAfterScan(): Promise<void> {
  const deadline = Date.now() + SCAN_WAIT_MAX_MS

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, SCAN_STATUS_POLL_MS))

    try {
      const body = await subsonicRequest('getScanStatus')

      if (!body.scanStatus?.scanning) {
        break
      }
    } catch {
      break
    }
  }

  dropIndexes()
}
