// Watches one Deezer playlist (read through deemix's Deezer login, so it may be private) and puts the
// release of every newly added track onto the download list and into deemix's queue right away.
// Tracks already in the playlist when it is set up are skipped unless asked for.

import { getDeemixPlaylistTracks, getDeemixUserPlaylists, isDeemixConfigured, type DeemixPlaylistTrack } from '../deemix/client.js'
import { getDeezerRelease } from '../deezer/release.js'
import {
  addWantedRelease,
  getHandledPlaylistTrackIds,
  getSetting,
  getWantedReleases,
  markPlaylistTracksHandled,
  setSetting,
} from '../db/syncStore.js'
import { sendWantedReleaseToDeemix } from '../wanted/deemixQueue.js'

const PLAYLIST_SETTING = 'discovery.playlist'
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
}

let runPromise: Promise<void> | null = null
let lastCheckAt: string | null = null
let lastError: string | null = null
let recentlyAdded: PlaylistWatchAddition[] = []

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
    )
  }

  setSetting(PLAYLIST_SETTING, JSON.stringify({ id: playlistId, title }))
  recentlyAdded = []
  lastError = null

  if (includeExisting) {
    void runPlaylistCheck()
  }
}

export function startPlaylistWatcher(): void {
  void runPlaylistCheck()
  setInterval(() => void runPlaylistCheck(), INTERVAL_MINUTES * 60 * 1000)
}
