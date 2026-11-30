// Watches one Deezer playlist (read through deemix's Deezer login, so it may be private) and puts the
// release of every newly added track onto the download list and into deemix's queue right away.
// Tracks already in the playlist when it is set up are skipped unless asked for. Optionally, taken-over
// tracks are removed from the playlist again once their release is downloaded.

import {
  getDeemixPlaylistTracks,
  getDeemixState,
  getDeemixUserPlaylists,
  isDeemixConfigured,
  type DeemixPlaylistTrack,
} from '../deemix/client.js'
import { isDeezerGwAvailable, removeSongsFromDeezerPlaylist, verifyDeezerGwLogin } from '../deezer/gwClient.js'
import { getDeezerRelease } from '../deezer/release.js'
import {
  addWantedRelease,
  getHandledPlaylistTrackIds,
  getPlaylistTracksToRemove,
  getSetting,
  getWantedReleases,
  markPlaylistTracksHandled,
  markPlaylistTracksRemoved,
  setSetting,
} from '../db/syncStore.js'
import { findQueueItem, getQueueKeys, sendWantedReleaseToDeemix } from '../wanted/deemixQueue.js'

const PLAYLIST_SETTING = 'discovery.playlist'
const REMOVE_SETTING = 'discovery.removeAfterDownload'
const REMOVAL_INTERVAL_MS = 5 * 60 * 1000
const INTERVAL_MINUTES = Math.max(1, Number(process.env.DISCOVERY_PLAYLIST_INTERVAL_MINUTES ?? 60))
const RECENT_LIMIT = 10

export interface WatchedPlaylist {
  id: string
  title: string
}

export interface PlaylistWatchAddition {
  releaseId: string
  title: string
  artistName: string
  addedAt: string
  // Set when deemix didn't take it; the download list's "download all" sends it again.
  error: string | null
}

export interface PlaylistWatchStatus {
  playlist: WatchedPlaylist | null
  intervalMinutes: number
  running: boolean
  lastCheckAt: string | null
  lastError: string | null
  recentlyAdded: PlaylistWatchAddition[]
  // Removes taken-over songs from the Deezer playlist once their release is downloaded.
  removeAfterDownload: boolean
  // Removing needs the ARL in Trackwave (not only inside a single-user deemix).
  removalAvailable: boolean
  removalError: string | null
  // Since the server started.
  removedCount: number
}

let runPromise: Promise<void> | null = null
let lastCheckAt: string | null = null
let lastError: string | null = null
let recentlyAdded: PlaylistWatchAddition[] = []
let removalPromise: Promise<void> | null = null
let removalError: string | null = null
let removedCount = 0

function isRemoveAfterDownloadEnabled(): boolean {
  return getSetting(REMOVE_SETTING) === 'true'
}

export function getWatchedPlaylist(): WatchedPlaylist | null {
  const raw = getSetting(PLAYLIST_SETTING)

  if (!raw) {
    return null
  }

  try {
    const value = JSON.parse(raw) as Partial<WatchedPlaylist>
    return value.id ? { id: String(value.id), title: String(value.title ?? value.id) } : null
  } catch {
    return null
  }
}

export function getPlaylistWatchStatus(): PlaylistWatchStatus {
  return {
    playlist: getWatchedPlaylist(),
    intervalMinutes: INTERVAL_MINUTES,
    running: Boolean(runPromise),
    lastCheckAt,
    lastError,
    recentlyAdded,
    removeAfterDownload: isRemoveAfterDownloadEnabled(),
    removalAvailable: isDeezerGwAvailable(),
    removalError,
    removedCount,
  }
}

function groupByRelease(tracks: DeemixPlaylistTrack[]): Map<string, DeemixPlaylistTrack[]> {
  const groups = new Map<string, DeemixPlaylistTrack[]>()

  for (const track of tracks) {
    groups.set(track.albumId, [...(groups.get(track.albumId) ?? []), track])
  }

  return groups
}

async function checkPlaylist(): Promise<void> {
  const playlist = getWatchedPlaylist()

  if (!playlist || !isDeemixConfigured()) {
    return
  }

  const tracks = await getDeemixPlaylistTracks(playlist.id)
  const handled = getHandledPlaylistTrackIds(playlist.id)
  const fresh = tracks.filter((track) => !handled.has(track.id))

  if (!fresh.length) {
    return
  }

  const wanted = new Set(
    getWantedReleases()
      .filter((item) => item.release.provider === 'deezer')
      .map((item) => item.release.id),
  )
  const failures: string[] = []

  // One release after another: deezerFetch and deemix both work through their requests in order.
  for (const [albumId, albumTracks] of groupByRelease(fresh)) {
    if (!wanted.has(albumId)) {
      let release

      try {
        release = await getDeezerRelease(albumId)
      } catch (error) {
        // Left unhandled, so the next check tries this release again.
        failures.push(`${albumTracks[0].title}: ${error instanceof Error ? error.message : 'lookup failed'}`)
        continue
      }

      addWantedRelease(release)
      wanted.add(albumId)
      const sent = await sendWantedReleaseToDeemix(release)

      recentlyAdded = [
        {
          releaseId: release.id,
          title: release.title,
          artistName: release.artistName,
          addedAt: new Date().toISOString(),
          error: sent.error ?? null,
        },
        ...recentlyAdded,
      ].slice(0, RECENT_LIMIT)
    }

    markPlaylistTracksHandled(
      playlist.id,
      albumTracks.map((track) => ({ trackId: track.id, albumId })),
      true,
    )
  }

  if (failures.length) {
    throw new Error(failures.join('; '))
  }
}

// Runs a check now, or waits for the one already running.
export function runPlaylistCheck(): Promise<void> {
  runPromise ??= checkPlaylist()
    .then(() => {
      lastError = null
    })
    .catch((error: unknown) => {
      lastError = error instanceof Error ? error.message : 'Playlist check failed.'
      // eslint-disable-next-line no-console
      console.error('Discovery playlist check failed:', lastError)
    })
    .finally(() => {
      lastCheckAt = new Date().toISOString()
      runPromise = null
      void runRemovals()
    })

  return runPromise
}

// null stops watching. Unless includeExisting is set, what's in the playlist now counts as handled.
export async function setWatchedPlaylist(playlistId: string | null, includeExisting = false): Promise<void> {
  if (!playlistId) {
    setSetting(PLAYLIST_SETTING, null)
    recentlyAdded = []
    lastError = null
    return
  }

  // Also proves that deemix can read the playlist before it is saved.
  const tracks = await getDeemixPlaylistTracks(playlistId)
  const playlists = await getDeemixUserPlaylists().catch(() => [])
  const title = playlists.find((playlist) => playlist.id === playlistId)?.title ?? playlistId

  if (!includeExisting) {
    markPlaylistTracksHandled(
      playlistId,
      tracks.map((track) => ({ trackId: track.id, albumId: track.albumId })),
      false,
    )
  }

  setSetting(PLAYLIST_SETTING, JSON.stringify({ id: playlistId, title }))
  recentlyAdded = []
  lastError = null
  removalError = null

  if (includeExisting) {
    void runPlaylistCheck()
  }
}

// Turning it on checks the ARL right away, so a problem shows up in the settings and not later.
export async function setRemoveAfterDownload(enabled: boolean): Promise<void> {
  if (enabled) {
    await verifyDeezerGwLogin()
  }

  setSetting(REMOVE_SETTING, enabled ? 'true' : null)
  removalError = null

  if (enabled) {
    void runRemovals()
  }
}

// A taken-over track is done once its release is downloaded. A release that is no longer on the
// download list was cleared after finishing (or dropped by hand), so its track goes as well.
async function removeDownloadedTracks(): Promise<void> {
  const playlist = getWatchedPlaylist()

  if (!playlist || !isRemoveAfterDownloadEnabled()) {
    return
  }

  const pending = getPlaylistTracksToRemove(playlist.id)

  if (!pending.length) {
    return
  }

  const { connection, queue } = await getDeemixState()

  if (!connection.loggedIn) {
    return
  }

  const items = getWantedReleases().filter((item) => item.release.provider === 'deezer')
  const byReleaseId = new Map(items.map((item) => [item.release.id, item]))
  const keys = await getQueueKeys(items)

  const done = pending.filter((track) => {
    const item = track.albumId ? byReleaseId.get(track.albumId) : undefined

    if (!item) {
      return true
    }

    // An import attempt only happens after a finished download.
    return Boolean(item.import) || findQueueItem(item, queue, keys)?.status === 'completed'
  })

  if (!done.length) {
    return
  }

  const trackIds = done.map((track) => track.trackId)
  await removeSongsFromDeezerPlaylist(playlist.id, trackIds)
  markPlaylistTracksRemoved(playlist.id, trackIds)
  removedCount += trackIds.length
}

function runRemovals(): Promise<void> {
  removalPromise ??= removeDownloadedTracks()
    .then(() => {
      removalError = null
    })
    .catch((error: unknown) => {
      removalError = error instanceof Error ? error.message : 'Removing songs from the playlist failed.'
      // eslint-disable-next-line no-console
      console.error('Discovery playlist removal failed:', removalError)
    })
    .finally(() => {
      removalPromise = null
    })

  return removalPromise
}

export function startPlaylistWatcher(): void {
  void runPlaylistCheck()
  setInterval(() => void runPlaylistCheck(), INTERVAL_MINUTES * 60 * 1000)
  // Downloads finish within minutes, so removals are checked more often than the playlist itself.
  setInterval(() => void runRemovals(), REMOVAL_INTERVAL_MS)
}
