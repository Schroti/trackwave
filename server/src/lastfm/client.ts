// Similar artists and similar tracks from Last.fm. Its similarity comes from a far larger listener
// base than ListenBrainz, which helps with smaller artists. Needs a (free) API key.

import path from 'node:path'
import { createSqliteCache } from '../cache/sqliteCache.js'
import { getLastfmApiKey } from '../weekly/settings.js'

const LASTFM_API_BASE = process.env.LASTFM_API_URL || 'https://ws.audioscrobbler.com/2.0/'
const REQUEST_TIMEOUT_MS = 15_000
// Last.fm asks for no more than 5 requests per second.
const REQUEST_SLOT_MS = 250
// Similarity moves slowly, and a weekly run asks for the same artists again.
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

const cache = createSqliteCache({
  tableName: 'lastfm_cache',
  dbPath: process.env.CACHE_DB_PATH ?? path.resolve(process.cwd(), 'data', 'trackwave-cache.db'),
  enabled: true,
})

let nextAllowedRequestAt = Date.now()

export interface LastfmSimilarArtist {
  name: string
  // 0..1, how similar Last.fm considers the artist.
  match: number
}

export interface LastfmSimilarTrack {
  title: string
  artist: string
  match: number
}

interface LastfmErrorBody {
  error?: number
  message?: string
}

interface SimilarArtistsBody extends LastfmErrorBody {
  similarartists?: { artist?: Array<{ name?: string; match?: string | number }> }
}

interface SimilarTracksBody extends LastfmErrorBody {
  similartracks?: { track?: Array<{ name?: string; match?: string | number; artist?: { name?: string } }> }
}

// Last.fm's code for "artist/track not found".
const NOT_FOUND_ERROR = 6

export function isLastfmConfigured(): boolean {
  return Boolean(getLastfmApiKey())
}

async function waitForSlot(): Promise<void> {
  const now = Date.now()
  const scheduledAt = Math.max(now, nextAllowedRequestAt)
  nextAllowedRequestAt = scheduledAt + REQUEST_SLOT_MS

  if (scheduledAt > now) {
    await new Promise((resolve) => setTimeout(resolve, scheduledAt - now))
  }
}

// Unknown artists/tracks come back as null (and are cached as such).
async function lastfmRequest<T extends LastfmErrorBody>(params: Record<string, string>): Promise<T | null> {
  const apiKey = getLastfmApiKey()

  if (!apiKey) {
    throw new Error('No Last.fm API key is set.')
  }

  const cacheKey = new URLSearchParams(params).toString()
  const cached = cache.getFresh<{ body: T | null }>(cacheKey)

  if (cached) {
    return cached.body
  }

  await waitForSlot()
  const query = new URLSearchParams({ ...params, api_key: apiKey, format: 'json' })
  const response = await fetch(`${LASTFM_API_BASE}?${query.toString()}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  const body = (await response.json().catch(() => null)) as T | null

  if (body?.error === NOT_FOUND_ERROR) {
    cache.set(cacheKey, { body: null }, CACHE_TTL_MS)
    return null
  }

  if (!response.ok || !body || body.error) {
    throw new Error(`Last.fm error: ${body?.message ?? response.status}`)
  }

  cache.set(cacheKey, { body }, CACHE_TTL_MS)
  return body
}

export async function getLastfmSimilarArtists(artist: string, limit = 30): Promise<LastfmSimilarArtist[]> {
  const body = await lastfmRequest<SimilarArtistsBody>({
    method: 'artist.getsimilar',
    artist,
    autocorrect: '1',
    limit: String(limit),
  })

  return (body?.similarartists?.artist ?? [])
    .filter((item) => item.name)
    .map((item) => ({ name: item.name!, match: Number(item.match ?? 0) || 0 }))
}

export async function getLastfmSimilarTracks(artist: string, title: string, limit = 20): Promise<LastfmSimilarTrack[]> {
  const body = await lastfmRequest<SimilarTracksBody>({
    method: 'track.getsimilar',
    artist,
    track: title,
    autocorrect: '1',
    limit: String(limit),
  })

  return (body?.similartracks?.track ?? [])
    .filter((item) => item.name && item.artist?.name)
    .map((item) => ({ title: item.name!, artist: item.artist!.name!, match: Number(item.match ?? 0) || 0 }))
}
