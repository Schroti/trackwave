// Runs the weekly playlist: a new one every Monday morning (or on demand), stored with its songs and,
// when switched on, mirrored into one private Deezer playlist that is refilled every week.

import {
  addSongsToDeezerPlaylist,
  createDeezerPlaylist,
  isDeezerGwAvailable,
  removeSongsFromDeezerPlaylist,
} from '../deezer/gwClient.js'
import {
  getLatestWeeklyPlaylist,
  getSetting,
  insertWeeklyPlaylist,
  setSetting,
  setWeeklyPlaylistDeezerResult,
  type WeeklyPlaylistRecord,
} from '../db/syncStore.js'
import { isMalojaConfigured } from '../maloja/client.js'
import { isNavidromeConfigured } from '../navidrome/client.js'
import { generateWeeklyTracks, type WeeklyStats, type WeeklyTrack } from './generator.js'
import { isDeezerPlaylistEnabled } from './settings.js'

const DEEZER_PLAYLIST_ID_SETTING = 'weekly.deezerPlaylistId'
// The songs Trackwave put into the Deezer playlist, so only those are taken out again next week.
const DEEZER_PLAYLIST_TRACKS_SETTING = 'weekly.deezerPlaylistTracks'
const DEEZER_PLAYLIST_TITLE = 'Trackwave Weekly'
const SCHEDULER_ENABLED = process.env.SCHEDULER_ENABLED !== 'false'
const TIMEZONE = process.env.SCHEDULER_TIMEZONE ?? 'Europe/Berlin'
// Monday from this hour on (local time) the new week's playlist is made.
const WEEKLY_HOUR = Number(process.env.WEEKLY_PLAYLIST_HOUR ?? 5)
const CHECK_INTERVAL_MS = 10 * 60 * 1000
// After a failed automatic run, the next automatic attempt waits this long.
const RETRY_AFTER_MS = 60 * 60 * 1000

export type WeeklyPlaylist = WeeklyPlaylistRecord<WeeklyTrack>

export interface WeeklyStatus {
  running: boolean
  lastRunAt: string | null
  lastError: string | null
  lastStats: WeeklyStats | null
  historyAvailable: boolean
}

let runPromise: Promise<void> | null = null
let lastRunAt: string | null = null
let lastError: string | null = null
let lastStats: WeeklyStats | null = null
let lastAutomaticAttemptAt = 0

export function isHistoryAvailable(): boolean {
  return isMalojaConfigured() || isNavidromeConfigured()
}

export function getWeeklyStatus(): WeeklyStatus {
  return { running: Boolean(runPromise), lastRunAt, lastError, lastStats, historyAvailable: isHistoryAvailable() }
}

export function getCurrentWeeklyPlaylist(): WeeklyPlaylist | null {
  return getLatestWeeklyPlaylist<WeeklyTrack>()
}

function getLocalParts(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''

  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    weekday: get('weekday'),
  }
}

// ISO week of the local date, e.g. "2026-W49".
export function getWeekKey(now = new Date()): string {
  const { year, month, day } = getLocalParts(now)
  const date = new Date(Date.UTC(year, month - 1, day))
  const weekday = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - weekday)
  const weekYear = date.getUTCFullYear()
  const week = Math.ceil(((date.getTime() - Date.UTC(weekYear, 0, 1)) / 86_400_000 + 1) / 7)
  return `${weekYear}-W${String(week).padStart(2, '0')}`
}

function getSyncedTrackIds(): string[] {
  try {
    const value = JSON.parse(getSetting(DEEZER_PLAYLIST_TRACKS_SETTING) ?? '[]') as unknown
    return Array.isArray(value) ? value.map(String) : []
  } catch {
    return []
  }
}

// Takes last week's songs out of the Deezer playlist and puts the new ones in. Songs added by hand
// stay. A playlist that was deleted in Deezer is created anew.
async function syncDeezerPlaylist(playlistId: number, tracks: WeeklyTrack[], weekKey: string): Promise<void> {
  if (!isDeezerPlaylistEnabled()) {
    return
  }

  if (!isDeezerGwAvailable()) {
    setWeeklyPlaylistDeezerResult(playlistId, null, 'No Deezer ARL is stored in Trackwave (deemix settings).')
    return
  }

  const trackIds = tracks.map((track) => track.trackId)
  let deezerId = getSetting(DEEZER_PLAYLIST_ID_SETTING)

  try {
    if (deezerId) {
      try {
        await removeSongsFromDeezerPlaylist(deezerId, getSyncedTrackIds())
        await addSongsToDeezerPlaylist(deezerId, trackIds)
      } catch {
        deezerId = null
      }
    }

    if (!deezerId) {
      deezerId = await createDeezerPlaylist(DEEZER_PLAYLIST_TITLE, `Trackwave Weekly ${weekKey}`, trackIds)
      setSetting(DEEZER_PLAYLIST_ID_SETTING, deezerId)
    }

    setSetting(DEEZER_PLAYLIST_TRACKS_SETTING, JSON.stringify(trackIds))
    setWeeklyPlaylistDeezerResult(playlistId, deezerId, null)
  } catch (error) {
    setWeeklyPlaylistDeezerResult(playlistId, null, error instanceof Error ? error.message : 'Deezer playlist failed.')
  }
}

async function generate(): Promise<void> {
  const weekKey = getWeekKey()
  const { tracks, stats } = await generateWeeklyTracks()

  if (!tracks.length) {
    throw new Error(stats.warnings[0] ?? 'No songs were found for the playlist.')
  }

  const playlistId = insertWeeklyPlaylist(weekKey, tracks)
  lastStats = stats
  await syncDeezerPlaylist(playlistId, tracks, weekKey)
}

// Starts a new playlist now, or waits for the one being made.
export function runWeeklyGeneration(): Promise<void> {
  runPromise ??= generate()
    .then(() => {
      lastError = null
    })
    .catch((error: unknown) => {
      lastError = error instanceof Error ? error.message : 'The weekly playlist could not be made.'
      // eslint-disable-next-line no-console
      console.error('Weekly playlist failed:', lastError)
    })
    .finally(() => {
      lastRunAt = new Date().toISOString()
      runPromise = null
    })

  return runPromise
}

// Puts the current playlist into Deezer again, e.g. right after the option was switched on.
export async function resyncDeezerPlaylist(): Promise<void> {
  const current = getCurrentWeeklyPlaylist()

  if (current && !current.deezerPlaylistId) {
    await syncDeezerPlaylist(current.id, current.tracks, current.weekKey)
  }
}

function isDue(now: Date): boolean {
  const latest = getCurrentWeeklyPlaylist()
  const weekKey = getWeekKey(now)

  if (latest?.weekKey === weekKey) {
    return false
  }

  const { weekday, hour } = getLocalParts(now)
  return weekday !== 'Mon' || hour >= WEEKLY_HOUR
}

export function startWeeklyScheduler(): void {
  if (!SCHEDULER_ENABLED) {
    return
  }

  const check = () => {
    const now = Date.now()

    if (runPromise || !isHistoryAvailable() || now - lastAutomaticAttemptAt < RETRY_AFTER_MS) {
      return
    }

    if (isDue(new Date(now))) {
      lastAutomaticAttemptAt = now
      void runWeeklyGeneration()
    }
  }

  check()
  setInterval(check, CHECK_INTERVAL_MS)
}
