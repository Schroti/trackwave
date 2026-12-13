import { mkdirSync } from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { runMigrations } from './migrate.js'
import type { Artist, ProviderId, Release, SyncStatus } from '../types.js'

interface DetailRow {
  payload_json: string
}

interface ReleaseRow {
  payload_json: string
}

interface FollowedArtistRow {
  provider: ProviderId
  artist_id: string
}

export type SyncJobStatus = 'queued' | 'running' | 'done' | 'dead'
export type SyncJobSource = 'follow' | 'nightly' | 'refresh'

export interface SyncJob {
  id: number
  provider: ProviderId
  artistId: string
  source: SyncJobSource
  status: SyncJobStatus
  attempts: number
  nextAttemptAt: string
  createdAt: string
  updatedAt: string
  lastError: string | null
}

interface SyncJobRow {
  id: number
  provider: ProviderId
  artist_id: string
  source: SyncJobSource
  status: SyncJobStatus
  attempts: number
  next_attempt_at: string
  created_at: string
  updated_at: string
  last_error: string | null
}

const defaultDbPath = path.resolve(process.cwd(), 'data', 'trackwave.db')
const dbPath = process.env.TRACKWAVE_DB_PATH ?? defaultDbPath

let db: Database.Database | null = null

function ensureDb(): Database.Database {
  if (db) {
    return db
  }

  const dbDir = path.dirname(dbPath)
  mkdirSync(dbDir, { recursive: true })

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  runMigrations(db)

  return db
}

function safeJsonParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function mapSyncJobRow(row: SyncJobRow): SyncJob {
  return {
    id: row.id,
    provider: row.provider,
    artistId: row.artist_id,
    source: row.source,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastError: row.last_error,
  }
}

export function upsertFollowedArtist(artist: Artist): void {
  const database = ensureDb()
  database
    .prepare(
      `INSERT INTO followed_artists (provider, artist_id, followed_at, sync_status, last_error)
       VALUES (?, ?, ?, 'idle', NULL)
       ON CONFLICT(provider, artist_id) DO UPDATE SET
         sync_status = 'idle',
         last_error = NULL`,
    )
    .run(artist.provider, artist.id, artist.followedAt)
}

export function removeFollowedArtist(provider: ProviderId, artistId: string): void {
  const database = ensureDb()

  const runRemoval = database.transaction((removeProvider: ProviderId, removeArtistId: string) => {
    database
      .prepare('DELETE FROM followed_artists WHERE provider = ? AND artist_id = ?')
      .run(removeProvider, removeArtistId)
    database.prepare('DELETE FROM artist_details WHERE provider = ? AND artist_id = ?').run(removeProvider, removeArtistId)
    database.prepare('DELETE FROM artist_releases WHERE provider = ? AND artist_id = ?').run(removeProvider, removeArtistId)
  })

  runRemoval(provider, artistId)
}

export function isFollowedArtist(provider: ProviderId, artistId: string): boolean {
  const database = ensureDb()
  const row = database
    .prepare('SELECT artist_id FROM followed_artists WHERE provider = ? AND artist_id = ?')
    .get(provider, artistId) as { artist_id: string } | undefined

  return Boolean(row)
}

export function setArtistSyncStatus(
  provider: ProviderId,
  artistId: string,
  syncStatus: SyncStatus,
  lastError: string | null,
): void {
  const database = ensureDb()
  database
    .prepare(
      `UPDATE followed_artists
       SET sync_status = ?, last_error = ?
       WHERE provider = ? AND artist_id = ?`,
    )
    .run(syncStatus, lastError, provider, artistId)
}

export function markFullSyncComplete(provider: ProviderId, artistId: string, syncedAt: string): void {
  const database = ensureDb()
  database
    .prepare(
      `UPDATE followed_artists
       SET sync_status = 'ok',
           last_error = NULL,
           last_full_sync_at = ?,
           last_incremental_sync_at = ?
       WHERE provider = ? AND artist_id = ?`,
    )
    .run(syncedAt, syncedAt, provider, artistId)
}

export function markIncrementalSyncComplete(provider: ProviderId, artistId: string, syncedAt: string): void {
  const database = ensureDb()
  database
    .prepare(
      `UPDATE followed_artists
       SET sync_status = 'ok',
           last_error = NULL,
           last_incremental_sync_at = ?
       WHERE provider = ? AND artist_id = ?`,
    )
    .run(syncedAt, provider, artistId)
}

export function upsertArtistDetail(artist: Artist): void {
  const database = ensureDb()
  const now = new Date().toISOString()

  database
    .prepare(
      `INSERT INTO artist_details (provider, artist_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(provider, artist_id) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
    )
    .run(artist.provider, artist.id, JSON.stringify(artist), now)
}

export function replaceArtistReleases(provider: ProviderId, artistId: string, releases: Release[]): void {
  const database = ensureDb()
  const now = new Date().toISOString()

  const insertStatement = database.prepare(
    `INSERT INTO artist_releases (provider, release_id, artist_id, release_date, payload_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider, artist_id, release_id) DO UPDATE SET
       release_date = excluded.release_date,
       payload_json = excluded.payload_json,
       updated_at = excluded.updated_at`,
  )

  const runReplace = database.transaction((replaceReleases: Release[]) => {
    database.prepare('DELETE FROM artist_releases WHERE provider = ? AND artist_id = ?').run(provider, artistId)

    for (const release of replaceReleases) {
      insertStatement.run(provider, release.id, artistId, release.releaseDate, JSON.stringify(release), now)
    }
  })

  runReplace(releases)
}

export function applySyncResult(provider: ProviderId, artistId: string, artist: Artist, releases: Release[]): void {
  const database = ensureDb()

  const runApply = database.transaction(() => {
    upsertArtistDetail(artist)
    replaceArtistReleases(provider, artistId, releases)
  })

  runApply()
}

export function getArtistDetailSnapshot(provider: ProviderId, artistId: string): Artist | null {
  const database = ensureDb()
  const row = database
    .prepare('SELECT payload_json FROM artist_details WHERE provider = ? AND artist_id = ?')
    .get(provider, artistId) as DetailRow | undefined

  if (!row) {
    return null
  }

  return safeJsonParse<Artist>(row.payload_json)
}

export function getArtistReleasesSnapshot(provider: ProviderId, artistId: string, limit: number | 'all'): Release[] {
  const database = ensureDb()

  const rows =
    limit === 'all'
      ? (database
          .prepare(
            `SELECT payload_json
             FROM artist_releases
             WHERE provider = ? AND artist_id = ?
             ORDER BY release_date DESC`,
          )
          .all(provider, artistId) as ReleaseRow[])
      : (database
          .prepare(
            `SELECT payload_json
             FROM artist_releases
             WHERE provider = ? AND artist_id = ?
             ORDER BY release_date DESC
             LIMIT ?`,
          )
          .all(provider, artistId, limit) as ReleaseRow[])

  return rows
    .map((row) => safeJsonParse<Release>(row.payload_json))
    .filter((value): value is Release => value !== null)
}

export function getFollowedArtistsForSync(): Array<{ provider: ProviderId; artistId: string }> {
  const database = ensureDb()
  const rows = database
    .prepare('SELECT provider, artist_id FROM followed_artists ORDER BY followed_at ASC')
    .all() as FollowedArtistRow[]

  return rows.map((row) => ({
    provider: row.provider,
    artistId: row.artist_id,
  }))
}

export function getFollowedArtistsWithDetail(): Artist[] {
  const database = ensureDb()
  const rows = database
    .prepare(
      `SELECT fa.provider AS provider, fa.artist_id AS artist_id, ad.payload_json AS payload_json
       FROM followed_artists fa
       LEFT JOIN artist_details ad ON ad.provider = fa.provider AND ad.artist_id = fa.artist_id
       ORDER BY fa.followed_at ASC`,
    )
    .all() as Array<{ provider: ProviderId; artist_id: string; payload_json: string | null }>

  return rows
    .map((row) => (row.payload_json ? safeJsonParse<Artist>(row.payload_json) : null))
    .filter((value): value is Artist => value !== null)
}

export function getStuckSyncingArtists(): Array<{ provider: ProviderId; artistId: string }> {
  const database = ensureDb()
  const rows = database
    .prepare("SELECT provider, artist_id FROM followed_artists WHERE sync_status = 'syncing'")
    .all() as FollowedArtistRow[]

  return rows.map((row) => ({ provider: row.provider, artistId: row.artist_id }))
}

export function findActiveSyncJob(provider: ProviderId, artistId: string): SyncJob | null {
  const database = ensureDb()
  const row = database
    .prepare(
      `SELECT * FROM sync_jobs
       WHERE provider = ? AND artist_id = ? AND status IN ('queued', 'running')
       ORDER BY created_at ASC
       LIMIT 1`,
    )
    .get(provider, artistId) as SyncJobRow | undefined

  return row ? mapSyncJobRow(row) : null
}

export function insertSyncJob(provider: ProviderId, artistId: string, source: SyncJobSource): SyncJob {
  const database = ensureDb()
  const now = new Date().toISOString()

  const result = database
    .prepare(
      `INSERT INTO sync_jobs (provider, artist_id, source, status, attempts, next_attempt_at, created_at, updated_at, last_error)
       VALUES (?, ?, ?, 'queued', 0, ?, ?, ?, NULL)`,
    )
    .run(provider, artistId, source, now, now, now)

  return mapSyncJobRow(
    database.prepare('SELECT * FROM sync_jobs WHERE id = ?').get(result.lastInsertRowid) as SyncJobRow,
  )
}

export function claimNextQueuedJob(): SyncJob | null {
  const database = ensureDb()
  const now = new Date().toISOString()

  const claim = database.transaction((claimNow: string): SyncJob | null => {
    const candidate = database
      .prepare(
        `SELECT * FROM sync_jobs
         WHERE status = 'queued' AND next_attempt_at <= ?
         ORDER BY next_attempt_at ASC
         LIMIT 1`,
      )
      .get(claimNow) as SyncJobRow | undefined

    if (!candidate) {
      return null
    }

    database
      .prepare("UPDATE sync_jobs SET status = 'running', updated_at = ? WHERE id = ? AND status = 'queued'")
      .run(claimNow, candidate.id)

    return mapSyncJobRow({ ...candidate, status: 'running', updated_at: claimNow })
  })

  return claim(now)
}

export function claimSyncJobById(id: number): SyncJob | null {
  const database = ensureDb()
  const now = new Date().toISOString()

  const claim = database.transaction((claimId: number, claimNow: string): SyncJob | null => {
    const result = database
      .prepare("UPDATE sync_jobs SET status = 'running', updated_at = ? WHERE id = ? AND status = 'queued'")
      .run(claimNow, claimId)

    if (result.changes === 0) {
      return null
    }

    return mapSyncJobRow(database.prepare('SELECT * FROM sync_jobs WHERE id = ?').get(claimId) as SyncJobRow)
  })

  return claim(id, now)
}

export function markSyncJobDone(id: number): void {
  const database = ensureDb()
  const now = new Date().toISOString()
  database.prepare("UPDATE sync_jobs SET status = 'done', updated_at = ? WHERE id = ?").run(now, id)
}

const MAX_SYNC_JOB_ATTEMPTS = 5
const RETRY_BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000]

function computeNextAttemptDelayMs(attempts: number): number {
  return RETRY_BACKOFF_MS[Math.min(attempts - 1, RETRY_BACKOFF_MS.length - 1)]
}

export function markSyncJobFailed(id: number, attempts: number, message: string): void {
  const database = ensureDb()
  const now = new Date()
  const nowIso = now.toISOString()

  if (attempts >= MAX_SYNC_JOB_ATTEMPTS) {
    database
      .prepare("UPDATE sync_jobs SET status = 'dead', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?")
      .run(attempts, message, nowIso, id)
    return
  }

  const nextAttemptAt = new Date(now.getTime() + computeNextAttemptDelayMs(attempts)).toISOString()

  database
    .prepare(
      `UPDATE sync_jobs
       SET status = 'queued', attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(attempts, message, nextAttemptAt, nowIso, id)
}

export function resetInterruptedSyncJobs(): SyncJob[] {
  const database = ensureDb()
  const now = new Date().toISOString()

  const reset = database.transaction((resetNow: string): SyncJob[] => {
    const stuck = database.prepare("SELECT * FROM sync_jobs WHERE status = 'running'").all() as SyncJobRow[]

    database
      .prepare("UPDATE sync_jobs SET status = 'queued', next_attempt_at = ?, updated_at = ? WHERE status = 'running'")
      .run(resetNow, resetNow)

    return stuck.map((row) => mapSyncJobRow({ ...row, status: 'queued', next_attempt_at: resetNow, updated_at: resetNow }))
  })

  return reset(now)
}

export function getSeenReleases(): Array<{ provider: ProviderId; releaseId: string }> {
  const database = ensureDb()
  const rows = database.prepare('SELECT provider, release_id FROM seen_releases').all() as Array<{
    provider: ProviderId
    release_id: string
  }>

  return rows.map((row) => ({ provider: row.provider, releaseId: row.release_id }))
}

export function markReleaseSeen(provider: ProviderId, releaseId: string): void {
  const database = ensureDb()
  database
    .prepare(
      `INSERT INTO seen_releases (provider, release_id, seen_at)
       VALUES (?, ?, ?)
       ON CONFLICT(provider, release_id) DO NOTHING`,
    )
    .run(provider, releaseId, new Date().toISOString())
}

export function unmarkReleaseSeen(provider: ProviderId, releaseId: string): void {
  const database = ensureDb()
  database.prepare('DELETE FROM seen_releases WHERE provider = ? AND release_id = ?').run(provider, releaseId)
}

export type WantedReleaseImportStatus = 'imported' | 'failed'

export interface WantedReleaseImport {
  status: WantedReleaseImportStatus
  message: string | null
  path: string | null
  mbid: string | null
  attemptedAt: string
}

export interface WantedRelease {
  release: Release
  addedAt: string
  queuedAt: string | null
  lastError: string | null
  // Last beets import attempt, null while none was made.
  import: WantedReleaseImport | null
  // The user confirmed importing it even though MusicBrainz has no cover for it.
  importWithoutCover: boolean
}

interface WantedReleaseRow {
  payload_json: string
  added_at: string
  queued_at: string | null
  last_error: string | null
  import_without_cover: number
  import_status: WantedReleaseImportStatus | null
  import_message: string | null
  import_path: string | null
  import_mbid: string | null
  import_attempted_at: string | null
}

function toWantedReleaseImport(row: WantedReleaseRow): WantedReleaseImport | null {
  if (!row.import_status || !row.import_attempted_at) {
    return null
  }

  return {
    status: row.import_status,
    message: row.import_message,
    path: row.import_path,
    mbid: row.import_mbid,
    attemptedAt: row.import_attempted_at,
  }
}

export function getWantedReleases(): WantedRelease[] {
  const database = ensureDb()
  const rows = database
    .prepare(
      `SELECT payload_json, added_at, queued_at, last_error, import_without_cover,
              import_status, import_message, import_path, import_mbid, import_attempted_at
       FROM wanted_releases
       ORDER BY added_at ASC`,
    )
    .all() as WantedReleaseRow[]

  return rows
    .map((row) => {
      const release = safeJsonParse<Release>(row.payload_json)

      return release
        ? {
            release,
            addedAt: row.added_at,
            queuedAt: row.queued_at,
            lastError: row.last_error,
            import: toWantedReleaseImport(row),
            importWithoutCover: row.import_without_cover === 1,
          }
        : null
    })
    .filter((value): value is WantedRelease => value !== null)
}

export function addWantedRelease(release: Release): void {
  const database = ensureDb()
  database
    .prepare(
      `INSERT INTO wanted_releases (provider, release_id, payload_json, added_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(provider, release_id) DO UPDATE SET payload_json = excluded.payload_json`,
    )
    .run(release.provider, release.id, JSON.stringify(release), new Date().toISOString())
}

export function removeWantedRelease(provider: ProviderId, releaseId: string): void {
  const database = ensureDb()
  database.prepare('DELETE FROM wanted_releases WHERE provider = ? AND release_id = ?').run(provider, releaseId)
}

export function markWantedReleaseQueued(provider: ProviderId, releaseId: string, error: string | null): void {
  const database = ensureDb()
  database
    .prepare(
      `UPDATE wanted_releases
       SET queued_at = CASE WHEN ? IS NULL THEN ? ELSE queued_at END,
           last_error = ?
       WHERE provider = ? AND release_id = ?`,
    )
    .run(error, new Date().toISOString(), error, provider, releaseId)
}

export function setWantedReleaseImport(
  provider: ProviderId,
  releaseId: string,
  result: Omit<WantedReleaseImport, 'attemptedAt'> | null,
): void {
  const database = ensureDb()
  database
    .prepare(
      `UPDATE wanted_releases
       SET import_status = ?, import_message = ?, import_path = ?, import_mbid = ?, import_attempted_at = ?
       WHERE provider = ? AND release_id = ?`,
    )
    .run(
      result?.status ?? null,
      result?.message ?? null,
      result?.path ?? null,
      result?.mbid ?? null,
      result ? new Date().toISOString() : null,
      provider,
      releaseId,
    )
}

export function setWantedReleaseImportWithoutCover(provider: ProviderId, releaseId: string, allowed: boolean): void {
  const database = ensureDb()
  database
    .prepare('UPDATE wanted_releases SET import_without_cover = ? WHERE provider = ? AND release_id = ?')
    .run(allowed ? 1 : 0, provider, releaseId)
}

export function getSetting(key: string): string | null {
  const database = ensureDb()
  const row = database.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

// null removes the setting so the caller falls back to its default (e.g. an env variable).
export function setSetting(key: string, value: string | null): void {
  const database = ensureDb()

  if (value === null) {
    database.prepare('DELETE FROM settings WHERE key = ?').run(key)
    return
  }

  database
    .prepare(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, value, new Date().toISOString())
}

export function getHandledPlaylistTrackIds(playlistId: string): Set<string> {
  const database = ensureDb()
  const rows = database
    .prepare('SELECT track_id FROM playlist_watch_tracks WHERE playlist_id = ?')
    .all(playlistId) as Array<{ track_id: string }>

  return new Set(rows.map((row) => row.track_id))
}

// takenOver: Trackwave put the track's release on the download list (not just found it at setup).
export function markPlaylistTracksHandled(
  playlistId: string,
  tracks: Array<{ trackId: string; albumId: string | null }>,
  takenOver: boolean,
): void {
  const database = ensureDb()
  const insert = database.prepare(
    `INSERT INTO playlist_watch_tracks (playlist_id, track_id, album_id, handled_at, taken_over)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(playlist_id, track_id) DO NOTHING`,
  )
  const handledAt = new Date().toISOString()

  database.transaction(() => {
    for (const track of tracks) {
      insert.run(playlistId, track.trackId, track.albumId, handledAt, takenOver ? 1 : 0)
    }
  })()
}

// Taken-over tracks that are still in the Deezer playlist as far as Trackwave knows.
export function getPlaylistTracksToRemove(playlistId: string): Array<{ trackId: string; albumId: string | null }> {
  const database = ensureDb()
  const rows = database
    .prepare(
      `SELECT track_id, album_id FROM playlist_watch_tracks
       WHERE playlist_id = ? AND taken_over = 1 AND removed_at IS NULL`,
    )
    .all(playlistId) as Array<{ track_id: string; album_id: string | null }>

  return rows.map((row) => ({ trackId: row.track_id, albumId: row.album_id }))
}

export function markPlaylistTracksRemoved(playlistId: string, trackIds: string[]): void {
  const database = ensureDb()
  const update = database.prepare(
    'UPDATE playlist_watch_tracks SET removed_at = ? WHERE playlist_id = ? AND track_id = ?',
  )
  const removedAt = new Date().toISOString()

  database.transaction(() => {
    for (const trackId of trackIds) {
      update.run(removedAt, playlistId, trackId)
    }
  })()
}

export interface WeeklyPlaylistRecord<T> {
  id: number
  weekKey: string
  createdAt: string
  deezerPlaylistId: string | null
  deezerError: string | null
  tracks: T[]
}

interface WeeklyPlaylistRow {
  id: number
  week_key: string
  created_at: string
  deezer_playlist_id: string | null
  deezer_error: string | null
}

function readWeeklyTracks<T>(database: Database.Database, playlistId: number): T[] {
  const rows = database
    .prepare('SELECT payload_json FROM weekly_tracks WHERE playlist_id = ? ORDER BY position')
    .all(playlistId) as Array<{ payload_json: string }>

  return rows.map((row) => safeJsonParse<T>(row.payload_json)).filter((track): track is T => track !== null)
}

export function getLatestWeeklyPlaylist<T>(): WeeklyPlaylistRecord<T> | null {
  const database = ensureDb()
  const row = database.prepare('SELECT * FROM weekly_playlists ORDER BY id DESC LIMIT 1').get() as
    | WeeklyPlaylistRow
    | undefined

  if (!row) {
    return null
  }

  return {
    id: row.id,
    weekKey: row.week_key,
    createdAt: row.created_at,
    deezerPlaylistId: row.deezer_playlist_id,
    deezerError: row.deezer_error,
    tracks: readWeeklyTracks<T>(database, row.id),
  }
}

export function insertWeeklyPlaylist<T extends { trackId: string }>(weekKey: string, tracks: T[]): number {
  const database = ensureDb()
  const insertTrack = database.prepare(
    'INSERT INTO weekly_tracks (playlist_id, position, track_id, payload_json) VALUES (?, ?, ?, ?)',
  )

  return database.transaction(() => {
    const result = database
      .prepare('INSERT INTO weekly_playlists (week_key, created_at) VALUES (?, ?)')
      .run(weekKey, new Date().toISOString())
    const playlistId = Number(result.lastInsertRowid)

    tracks.forEach((track, index) => insertTrack.run(playlistId, index, track.trackId, JSON.stringify(track)))
    return playlistId
  })()
}

export function setWeeklyPlaylistDeezerResult(id: number, deezerPlaylistId: string | null, error: string | null): void {
  ensureDb()
    .prepare('UPDATE weekly_playlists SET deezer_playlist_id = ?, deezer_error = ? WHERE id = ?')
    .run(deezerPlaylistId, error, id)
}

// Songs of the most recent playlists, so they (and new artists) aren't suggested again for a few weeks.
export function getRecentWeeklyTracks<T>(playlistCount: number): T[] {
  const rows = ensureDb()
    .prepare(
      `SELECT payload_json FROM weekly_tracks
       WHERE playlist_id IN (SELECT id FROM weekly_playlists ORDER BY id DESC LIMIT ?)`,
    )
    .all(playlistCount) as Array<{ payload_json: string }>

  return rows.map((row) => safeJsonParse<T>(row.payload_json)).filter((track): track is T => track !== null)
}

export interface RecommendationBan {
  provider: ProviderId
  artistId: string
  artistName: string
  bannedAt: string
}

export function getRecommendationBans(): RecommendationBan[] {
  const rows = ensureDb()
    .prepare('SELECT provider, artist_id, artist_name, banned_at FROM recommendation_bans ORDER BY banned_at DESC')
    .all() as Array<{ provider: ProviderId; artist_id: string; artist_name: string; banned_at: string }>

  return rows.map((row) => ({
    provider: row.provider,
    artistId: row.artist_id,
    artistName: row.artist_name,
    bannedAt: row.banned_at,
  }))
}

export function addRecommendationBan(provider: ProviderId, artistId: string, artistName: string): void {
  ensureDb()
    .prepare(
      `INSERT INTO recommendation_bans (provider, artist_id, artist_name, banned_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(provider, artist_id) DO NOTHING`,
    )
    .run(provider, artistId, artistName, new Date().toISOString())
}

export function removeRecommendationBan(provider: ProviderId, artistId: string): void {
  ensureDb().prepare('DELETE FROM recommendation_bans WHERE provider = ? AND artist_id = ?').run(provider, artistId)
}

export interface FollowSuggestionIgnore {
  key: string
  name: string
  ignoredAt: string
}

export function getFollowSuggestionIgnores(): FollowSuggestionIgnore[] {
  const rows = ensureDb()
    .prepare('SELECT artist_key, artist_name, ignored_at FROM follow_suggestion_ignores ORDER BY ignored_at DESC')
    .all() as Array<{ artist_key: string; artist_name: string; ignored_at: string }>

  return rows.map((row) => ({ key: row.artist_key, name: row.artist_name, ignoredAt: row.ignored_at }))
}

export function addFollowSuggestionIgnore(key: string, name: string): void {
  ensureDb()
    .prepare(
      `INSERT INTO follow_suggestion_ignores (artist_key, artist_name, ignored_at) VALUES (?, ?, ?)
       ON CONFLICT(artist_key) DO NOTHING`,
    )
    .run(key, name, new Date().toISOString())
}

export function removeFollowSuggestionIgnore(key: string): void {
  ensureDb().prepare('DELETE FROM follow_suggestion_ignores WHERE artist_key = ?').run(key)
}
