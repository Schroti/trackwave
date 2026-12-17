import type {
  Artist,
  ArtistDetailResponse,
  ArtistReleasesResponse,
  Release,
  SearchArtistsResponse,
} from '../types'

export type MusicProvider = 'spotify' | 'deezer'

interface FollowArtistResponse {
  artist: Artist
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || `Request failed: ${response.status}`)
  }

  return response.json() as Promise<T>
}

export async function searchArtists(
  query: string,
  limit = 8,
  provider?: MusicProvider,
): Promise<Artist[]> {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
  })

  if (provider) {
    params.set('provider', provider)
  }

  const response = await fetch(`/api/search-artists?${params.toString()}`)
  const data = await parseResponse<SearchArtistsResponse>(response)
  return data.artists
}

export async function getArtistReleases(
  artistId: string,
  limit: number | 'all' = 10,
  provider?: MusicProvider,
): Promise<ArtistReleasesResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
  })

  if (provider) {
    params.set('provider', provider)
  }

  const response = await fetch(`/api/artists/${artistId}/releases?${params.toString()}`)
  return parseResponse<ArtistReleasesResponse>(response)
}

export async function getArtistDetail(artistId: string, provider?: MusicProvider): Promise<ArtistDetailResponse> {
  const params = new URLSearchParams()

  if (provider) {
    params.set('provider', provider)
  }

  const query = params.toString()
  const endpoint = query ? `/api/artists/${artistId}/detail?${query}` : `/api/artists/${artistId}/detail`
  const response = await fetch(endpoint)
  return parseResponse<ArtistDetailResponse>(response)
}

export async function fetchFollowedArtists(): Promise<Artist[]> {
  const response = await fetch('/api/artists')
  const data = await parseResponse<{ artists: Artist[] }>(response)
  return data.artists
}

export async function followArtist(artist: Artist): Promise<Artist> {
  const response = await fetch('/api/artists/follow', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(artist),
  })

  const data = await parseResponse<FollowArtistResponse>(response)
  return data.artist
}

export async function unfollowArtist(artistId: string, provider: MusicProvider): Promise<void> {
  const params = new URLSearchParams({ provider })
  const response = await fetch(`/api/artists/${artistId}/follow?${params.toString()}`, {
    method: 'DELETE',
  })

  await parseResponse<{ unfollowed: boolean }>(response)
}

export async function refreshArtist(artistId: string, provider: MusicProvider): Promise<void> {
  const params = new URLSearchParams({ provider })
  const response = await fetch(`/api/artists/${artistId}/refresh?${params.toString()}`, {
    method: 'POST',
  })

  await parseResponse<{ syncedAt: string }>(response)
}

export interface MusicbrainzStatus {
  found: boolean
  mbid?: string
  // 'barcode': the release exists in MusicBrainz but isn't linked to this URL yet.
  matchedBy?: 'url' | 'barcode'
}

export async function getMusicbrainzStatus(
  url: string,
  entity: 'release' | 'artist',
  refresh = false,
  options: { priority?: 'high' | 'normal'; signal?: AbortSignal } = {},
): Promise<MusicbrainzStatus> {
  const params = new URLSearchParams({ url, entity })

  if (refresh) {
    params.set('refresh', '1')
  }

  if (options.priority === 'high') {
    params.set('priority', 'high')
  }

  const response = await fetch(`/api/musicbrainz/status?${params.toString()}`, { signal: options.signal })
  return parseResponse<MusicbrainzStatus>(response)
}

export interface SeenRelease {
  provider: MusicProvider
  releaseId: string
}

export async function fetchSeenReleases(): Promise<SeenRelease[]> {
  const response = await fetch('/api/releases/seen')
  const data = await parseResponse<{ seen: SeenRelease[] }>(response)
  return data.seen
}

export async function setReleaseSeen(releaseId: string, provider: MusicProvider, seen: boolean): Promise<void> {
  const params = new URLSearchParams({ provider })
  const response = await fetch(`/api/releases/${releaseId}/seen?${params.toString()}`, {
    method: seen ? 'PUT' : 'DELETE',
  })

  await parseResponse<{ seen: boolean }>(response)
}

export type DeemixDownloadStatus = 'inQueue' | 'downloading' | 'completed' | 'withErrors' | 'failed'

export interface DeemixConnectionStatus {
  configured: boolean
  reachable: boolean
  loggedIn: boolean
  userName?: string
  error?: string
}

export interface WantedReleaseItem {
  release: Release
  addedAt: string
  queuedAt: string | null
  lastError: string | null
  downloadable: boolean
  download: {
    status: DeemixDownloadStatus
    progress: number
    downloaded: number
    failed: number
    size: number
  } | null
  // null while there is nothing to import yet, or when no beets import API is set up.
  import: WantedReleaseImport | null
}

export type WantedReleaseImportStatus =
  | 'waitingForMbid'
  | 'waitingForCover'
  | 'missingCover'
  | 'pending'
  | 'importing'
  | 'imported'
  | 'failed'
  | 'incomplete'

export interface WantedReleaseImport {
  status: WantedReleaseImportStatus
  message: string | null
  // Folder and MBID as the beets container sees them.
  path: string | null
  mbid: string | null
}

export interface BeetsConnectionStatus {
  configured: boolean
  reachable: boolean
  busy?: boolean
  error?: string
}

export interface WantedReleasesResponse {
  deemix: DeemixConnectionStatus
  beets: BeetsConnectionStatus
  items: WantedReleaseItem[]
}

export async function fetchWantedReleases(): Promise<WantedReleasesResponse> {
  const response = await fetch('/api/wanted')
  return parseResponse<WantedReleasesResponse>(response)
}

// download also sends the release to deemix right away.
export async function addWantedRelease(release: Release, download = false): Promise<void> {
  const query = download ? '?download=1' : ''
  const response = await fetch(`/api/wanted/${release.id}${query}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(release),
  })

  await parseResponse<{ wanted: boolean }>(response)
}

export async function removeWantedRelease(releaseId: string, provider: MusicProvider): Promise<void> {
  const params = new URLSearchParams({ provider })
  const response = await fetch(`/api/wanted/${releaseId}?${params.toString()}`, {
    method: 'DELETE',
  })

  await parseResponse<{ wanted: boolean }>(response)
}

export async function downloadWantedReleases(): Promise<Array<{ releaseId: string; ok: boolean; error?: string }>> {
  const response = await fetch('/api/wanted/download', { method: 'POST' })
  const data = await parseResponse<{ results: Array<{ releaseId: string; ok: boolean; error?: string }> }>(response)
  return data.results
}

// Also re-checks the cover; withoutCover confirms importing a release that has none.
export async function retryWantedReleaseImport(
  releaseId: string,
  provider: MusicProvider,
  withoutCover = false,
): Promise<void> {
  const params = new URLSearchParams({ provider })

  if (withoutCover) {
    params.set('withoutCover', '1')
  }

  const response = await fetch(`/api/wanted/${releaseId}/import?${params.toString()}`, { method: 'POST' })
  await parseResponse<{ started: boolean }>(response)
}

export async function clearCompletedWantedReleases(): Promise<number> {
  const response = await fetch('/api/wanted?status=completed', { method: 'DELETE' })
  const data = await parseResponse<{ removed: number }>(response)
  return data.removed
}

export type DeemixSettingSource = 'settings' | 'env' | 'none'

export interface DeemixSettings {
  url: string
  urlSource: DeemixSettingSource
  arlSet: boolean
  arlSource: DeemixSettingSource
  arlHint: string | null
}

export async function fetchDeemixSettings(): Promise<DeemixSettings> {
  const response = await fetch('/api/settings/deemix')
  return parseResponse<DeemixSettings>(response)
}

// undefined keeps a value, null removes the saved one (falls back to the server environment).
export async function saveDeemixSettings(update: {
  url?: string | null
  arl?: string | null
}): Promise<{ settings: DeemixSettings; connection: DeemixConnectionStatus }> {
  const response = await fetch('/api/settings/deemix', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(update),
  })

  return parseResponse<{ settings: DeemixSettings; connection: DeemixConnectionStatus }>(response)
}

export async function fetchDeemixStatus(): Promise<DeemixConnectionStatus> {
  const response = await fetch('/api/settings/deemix/status')
  return parseResponse<DeemixConnectionStatus>(response)
}

export interface BeetsSettings {
  url: string
  urlSource: DeemixSettingSource
  deemixDir: string
  deemixDirSource: DeemixSettingSource
}

export async function fetchBeetsSettings(): Promise<BeetsSettings> {
  const response = await fetch('/api/settings/beets')
  return parseResponse<BeetsSettings>(response)
}

// undefined keeps a value, null removes the saved one (falling back to the server environment).
export async function saveBeetsSettings(update: {
  url?: string | null
  deemixDir?: string | null
}): Promise<{ settings: BeetsSettings; connection: BeetsConnectionStatus }> {
  const response = await fetch('/api/settings/beets', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(update),
  })

  return parseResponse<{ settings: BeetsSettings; connection: BeetsConnectionStatus }>(response)
}

export async function fetchBeetsStatus(): Promise<BeetsConnectionStatus> {
  const response = await fetch('/api/settings/beets/status')
  return parseResponse<BeetsConnectionStatus>(response)
}

export interface NavidromeSettings {
  url: string
  urlSource: DeemixSettingSource
  user: string
  userSource: DeemixSettingSource
  passwordSet: boolean
  passwordSource: DeemixSettingSource
}

export interface NavidromeConnectionStatus {
  configured: boolean
  reachable: boolean
  albumCount?: number
  error?: string
}

export async function fetchNavidromeSettings(): Promise<NavidromeSettings> {
  const response = await fetch('/api/settings/navidrome')
  return parseResponse<NavidromeSettings>(response)
}

// undefined keeps a value, null removes the saved one (falling back to the server environment).
export async function saveNavidromeSettings(update: {
  url?: string | null
  user?: string | null
  password?: string | null
}): Promise<{ settings: NavidromeSettings; connection: NavidromeConnectionStatus }> {
  const response = await fetch('/api/settings/navidrome', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(update),
  })

  return parseResponse<{ settings: NavidromeSettings; connection: NavidromeConnectionStatus }>(response)
}

export async function fetchNavidromeStatus(): Promise<NavidromeConnectionStatus> {
  const response = await fetch('/api/settings/navidrome/status')
  return parseResponse<NavidromeConnectionStatus>(response)
}

export interface LibraryAlbum {
  id: string
  name: string
  artist: string
  artists: string[]
  songCount: number
  mbid: string | null
  releaseTypes?: string[]
}

export interface LibraryAlbumsResponse {
  configured: boolean
  albums: LibraryAlbum[]
  // [title, artist, albumId] of the songs on albums and EPs.
  songs?: Array<[string, string, string]>
}

export async function fetchLibraryAlbums(): Promise<LibraryAlbumsResponse> {
  const response = await fetch('/api/library/albums')
  return parseResponse<LibraryAlbumsResponse>(response)
}

export interface CleanupAlbumRef {
  id: string
  name: string
  artist: string
}

export interface DuplicateSingle {
  single: CleanupAlbumRef & { mbid: string | null; songCount: number }
  album: CleanupAlbumRef
  tracks: string[]
  otherTracks: string[]
}

export interface MalojaFix {
  key: string
  artist: string
  fromAlbum: string
  toAlbum: string
  tracks: Array<{ id: number; title: string; scrobbles: number }>
  mode: 'move' | 'rename' | null
}

export interface MalojaAlbumMerge {
  key: string
  title: string
  target: { id: number; artists: string[]; scrobbles: number }
  sources: Array<{ id: number; artists: string[]; scrobbles: number }>
  inLibrary: boolean
}

export interface LibraryCleanup {
  navidromeConfigured: boolean
  malojaConfigured: boolean
  malojaEditable: boolean
  beetsConfigured: boolean
  duplicates: DuplicateSingle[]
  malojaFixes: MalojaFix[]
  malojaAlbumMerges: MalojaAlbumMerge[]
  malojaError?: string
  generatedAt: string
}

export async function fetchLibraryCleanup(refresh = false): Promise<LibraryCleanup> {
  return parseJsonResponse<LibraryCleanup>(await fetch(`/api/library/cleanup${refresh ? '?refresh=1' : ''}`))
}

export interface CleanupApplyResult {
  applied: number
  errors: string[]
  analysis: LibraryCleanup
}

// No keys: all fixes.
export async function applyMalojaFixes(keys?: string[]): Promise<CleanupApplyResult> {
  return postCleanup('/api/library/cleanup/maloja', keys)
}

// No keys: all split albums.
export async function mergeMalojaAlbums(keys?: string[]): Promise<CleanupApplyResult> {
  return postCleanup('/api/library/cleanup/maloja-albums', keys)
}

async function postCleanup(url: string, keys?: string[]): Promise<CleanupApplyResult> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(keys ? { keys } : {}),
  })
  return parseJsonResponse<CleanupApplyResult>(response)
}

export async function removeDuplicateSingle(albumId: string): Promise<LibraryCleanup> {
  const response = await fetch(`/api/library/cleanup/singles/${encodeURIComponent(albumId)}`, { method: 'DELETE' })
  return parseJsonResponse<LibraryCleanup>(response)
}

export type ReleaseLookupKind = 'track' | 'album' | 'playlist' | 'search'

export interface ReleaseLookupItem {
  release: Release
  // The songs that led to this release (linked track, playlist entries or search hits).
  tracks: string[]
}

export interface ReleaseLookupResponse {
  kind: ReleaseLookupKind
  items: ReleaseLookupItem[]
}

// Resolves a pasted Deezer link (track, album, playlist, share link) or a song search to releases.
export async function lookupReleases(query: string, signal?: AbortSignal): Promise<ReleaseLookupResponse> {
  const params = new URLSearchParams({ q: query })
  const response = await fetch(`/api/lookup?${params.toString()}`, { signal })

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Request failed: ${response.status}`)
  }

  return response.json() as Promise<ReleaseLookupResponse>
}

export interface DeezerPlaylistOption {
  id: string
  title: string
  trackCount: number
  pictureUrl: string | null
}

export interface PlaylistWatchAddition {
  releaseId: string
  title: string
  artistName: string
  addedAt: string
  error: string | null
}

export interface PlaylistWatchStatus {
  playlist: { id: string; title: string } | null
  intervalMinutes: number
  running: boolean
  lastCheckAt: string | null
  lastError: string | null
  recentlyAdded: PlaylistWatchAddition[]
  removeAfterDownload: boolean
  removalAvailable: boolean
  removalError: string | null
  removedCount: number
}

export async function saveRemoveAfterDownload(enabled: boolean): Promise<PlaylistWatchStatus> {
  const response = await fetch('/api/settings/discovery/remove-after-download', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
  return parseJsonResponse<PlaylistWatchStatus>(response)
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Request failed: ${response.status}`)
  }

  return response.json() as Promise<T>
}

export async function fetchPlaylistWatch(): Promise<PlaylistWatchStatus> {
  return parseJsonResponse<PlaylistWatchStatus>(await fetch('/api/settings/discovery'))
}

// The playlists of the Deezer account deemix is logged in with.
export async function fetchDeezerPlaylists(): Promise<DeezerPlaylistOption[]> {
  const data = await parseJsonResponse<{ playlists: DeezerPlaylistOption[] }>(
    await fetch('/api/settings/discovery/playlists'),
  )
  return data.playlists
}

export async function savePlaylistWatch(playlistId: string | null, includeExisting = false): Promise<PlaylistWatchStatus> {
  const response = await fetch('/api/settings/discovery', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playlistId, includeExisting }),
  })
  return parseJsonResponse<PlaylistWatchStatus>(response)
}

export async function checkPlaylistWatch(): Promise<PlaylistWatchStatus> {
  return parseJsonResponse<PlaylistWatchStatus>(await fetch('/api/settings/discovery/check', { method: 'POST' }))
}

export interface WeeklySettings {
  malojaUrl: string
  malojaUrlSource: DeemixSettingSource
  malojaPasswordSet: boolean
  malojaPasswordSource: DeemixSettingSource
  lastfmKeySet: boolean
  lastfmKeySource: DeemixSettingSource
  size: number
  underground: number
  deezerPlaylist: boolean
}

export interface MalojaStatus {
  configured: boolean
  reachable: boolean
  version?: string
  error?: string
  login?: 'ok' | 'missing' | 'rejected' | 'failed'
  loginError?: string
}

export interface WeeklySettingsResponse {
  settings: WeeklySettings
  maloja: MalojaStatus
}

export async function fetchWeeklySettings(): Promise<WeeklySettingsResponse> {
  return parseJsonResponse<WeeklySettingsResponse>(await fetch('/api/settings/weekly'))
}

// undefined keeps a value, null removes the saved one (falling back to the server environment).
export async function saveWeeklySettings(update: {
  malojaUrl?: string | null
  malojaPassword?: string | null
  lastfmApiKey?: string | null
  size?: number
  underground?: number
  deezerPlaylist?: boolean
}): Promise<WeeklySettingsResponse> {
  const response = await fetch('/api/settings/weekly', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  })
  return parseJsonResponse<WeeklySettingsResponse>(response)
}

export type WeeklyTrackKind = 'known' | 'new'
export type WeeklyTrackSource = 'artist' | 'related' | 'similarTrack'

export interface WeeklyTrack {
  trackId: string
  title: string
  artistId: string
  artistName: string
  artistNames: string[]
  albumId: string
  albumTitle: string
  coverUrl: string
  duration: number
  kind: WeeklyTrackKind
  source: WeeklyTrackSource
  because: string[]
  fans: number | null
  release: Release | null
}

export interface WeeklyStats {
  historySource: 'maloja' | 'navidrome'
  seeds: number
  heardSongs: number
  knownCandidates: number
  newCandidates: number
  similarTrackCandidates: number
  lastfm: boolean
  warnings: string[]
}

export interface WeeklyPlaylist {
  id: number
  weekKey: string
  createdAt: string
  deezerPlaylistId: string | null
  deezerError: string | null
  deezerUrl: string | null
  tracks: WeeklyTrack[]
}

export interface RecommendationBan {
  artistId: string
  artistName: string
  bannedAt: string
}

export interface WeeklyResponse {
  status: {
    running: boolean
    lastRunAt: string | null
    lastError: string | null
    lastStats: WeeklyStats | null
    historyAvailable: boolean
  }
  deezerPlaylistEnabled: boolean
  playlist: WeeklyPlaylist | null
  bans: RecommendationBan[]
}

export async function fetchWeekly(): Promise<WeeklyResponse> {
  return parseJsonResponse<WeeklyResponse>(await fetch('/api/weekly'))
}

export async function generateWeekly(): Promise<WeeklyResponse> {
  return parseJsonResponse<WeeklyResponse>(await fetch('/api/weekly/generate', { method: 'POST' }))
}

export async function banWeeklyArtist(artistId: string, artistName: string): Promise<WeeklyResponse> {
  const response = await fetch(`/api/weekly/bans/${encodeURIComponent(artistId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ artistName }),
  })
  return parseJsonResponse<WeeklyResponse>(response)
}

export async function unbanWeeklyArtist(artistId: string): Promise<WeeklyResponse> {
  return parseJsonResponse<WeeklyResponse>(
    await fetch(`/api/weekly/bans/${encodeURIComponent(artistId)}`, { method: 'DELETE' }),
  )
}

export function weeklyPreviewUrl(trackId: string): string {
  return `/api/weekly/tracks/${encodeURIComponent(trackId)}/preview`
}

export interface FollowSuggestion {
  key: string
  name: string
  library: { albums: number; songs: number } | null
  recent: { scrobbles: number } | null
  // The Deezer artist the name was matched to; null when Deezer found nobody.
  artist: Artist | null
  exactMatch: boolean
}

export interface FollowSuggestionIgnore {
  key: string
  name: string
  ignoredAt: string
}

export interface FollowSuggestionsResponse {
  navidromeConfigured: boolean
  malojaConfigured: boolean
  recentDays: number
  library: FollowSuggestion[]
  recent: FollowSuggestion[]
  ignored: FollowSuggestionIgnore[]
  errors: string[]
}

export async function fetchFollowSuggestions(): Promise<FollowSuggestionsResponse> {
  return parseJsonResponse<FollowSuggestionsResponse>(await fetch('/api/suggestions'))
}

export async function ignoreFollowSuggestion(name: string): Promise<FollowSuggestionIgnore[]> {
  const response = await fetch('/api/suggestions/ignores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  return (await parseJsonResponse<{ ignored: FollowSuggestionIgnore[] }>(response)).ignored
}

export async function restoreFollowSuggestion(key: string): Promise<FollowSuggestionIgnore[]> {
  const response = await fetch(`/api/suggestions/ignores/${encodeURIComponent(key)}`, { method: 'DELETE' })
  return (await parseJsonResponse<{ ignored: FollowSuggestionIgnore[] }>(response)).ignored
}
