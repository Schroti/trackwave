// Reads the listening history from Maloja's native API (/apis/mlj_1). Reading needs no API key.
// Artists come as plain names; there are no MusicBrainz or Deezer ids in Maloja.

import { getMalojaUrl } from '../weekly/settings.js'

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
  track?: {
    artists?: string[]
    title?: string
    album?: { albumtitle?: string } | null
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

export interface MalojaStatus {
  configured: boolean
  reachable: boolean
  version?: string
  error?: string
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
    return { configured: true, reachable: true, version: body.versionstring }
  } catch (error) {
    return { configured: true, reachable: false, error: error instanceof Error ? error.message : 'Maloja unreachable' }
  }
}
