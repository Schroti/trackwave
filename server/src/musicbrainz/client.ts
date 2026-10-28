import { getMusicbrainzCachedPayload, setMusicbrainzCachedPayload } from '../cache/musicbrainzCache.js'
import { fetchDeezerAlbumUpc } from '../deezer/client.js'

const MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2'
const MUSICBRAINZ_REQUEST_SLOT_MS = Number(process.env.MUSICBRAINZ_REQUEST_SLOT_MS ?? 1100)
const MUSICBRAINZ_USER_AGENT = process.env.MUSICBRAINZ_CONTACT || 'Trackwave/1.0 ( contact-not-configured )'
const MUSICBRAINZ_CACHE_TTL_FOUND_MS = Number(process.env.MUSICBRAINZ_CACHE_TTL_FOUND_MS ?? 30 * 24 * 60 * 60 * 1000)
const MUSICBRAINZ_CACHE_TTL_MISSING_MS = Number(process.env.MUSICBRAINZ_CACHE_TTL_MISSING_MS ?? 24 * 60 * 60 * 1000)

let nextAllowedRequestAt = Date.now()

export type MusicbrainzEntity = 'release' | 'artist'

export interface MusicbrainzStatus {
  found: boolean
  mbid?: string
  // 'barcode': the release exists in MusicBrainz but has no relation to this URL yet.
  matchedBy?: 'url' | 'barcode'
}

interface CheckMusicbrainzStatusOptions {
  refresh?: boolean
}

interface MusicbrainzRelation {
  release?: { id: string }
  artist?: { id: string }
}

interface MusicbrainzUrlResponse {
  relations?: MusicbrainzRelation[]
}

interface MusicbrainzReleaseSearchResponse {
  releases?: Array<{
    id: string
    barcode?: string | null
  }>
}

async function scheduleMusicbrainzRequest<T>(request: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const scheduledAt = Math.max(now, nextAllowedRequestAt)
  nextAllowedRequestAt = scheduledAt + MUSICBRAINZ_REQUEST_SLOT_MS
  const waitMs = scheduledAt - now

  if (waitMs > 0) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, waitMs)
    })
  }

  return request()
}

function musicbrainzFetch(path: string): Promise<Response> {
  return scheduleMusicbrainzRequest(() =>
    fetch(`${MUSICBRAINZ_API_BASE}${path}`, { headers: { 'User-Agent': MUSICBRAINZ_USER_AGENT } }),
  )
}

function parseDeezerAlbumId(url: string): string | undefined {
  return /deezer\.com\/(?:[a-z]{2}\/)?album\/(\d+)/i.exec(url)?.[1]
}

// Deezer and MusicBrainz don't always agree on leading zeros (EAN-13 vs. UPC-A).
function normalizeBarcode(value: string): string {
  return value.replace(/^0+/, '')
}

async function findReleaseByBarcode(upc: string): Promise<string | undefined> {
  const normalized = normalizeBarcode(upc)

  if (!normalized) {
    return undefined
  }

  const variants = [...new Set([upc, normalized, `0${normalized}`])]
  const query = variants.map((variant) => `barcode:${variant}`).join(' OR ')
  const response = await musicbrainzFetch(`/release?query=${encodeURIComponent(query)}&limit=5&fmt=json`)

  if (!response.ok) {
    throw new Error(`MusicBrainz API error ${response.status}`)
  }

  const payload = (await response.json()) as MusicbrainzReleaseSearchResponse
  const match = (payload.releases ?? []).find(
    (release) => release.barcode && normalizeBarcode(release.barcode) === normalized,
  )

  return match?.id
}

async function checkReleaseBarcode(url: string): Promise<string | undefined> {
  const albumId = parseDeezerAlbumId(url)

  if (!albumId) {
    return undefined
  }

  const upc = await fetchDeezerAlbumUpc(albumId)
  return upc ? findReleaseByBarcode(upc) : undefined
}

export async function checkMusicbrainzStatus(
  url: string,
  entity: MusicbrainzEntity,
  options: CheckMusicbrainzStatusOptions = {},
): Promise<MusicbrainzStatus> {
  const cacheKey = `${entity}:${url}`
  const cachedStatus = options.refresh ? undefined : getMusicbrainzCachedPayload<MusicbrainzStatus>(cacheKey)

  if (cachedStatus) {
    return cachedStatus
  }

  const response = await musicbrainzFetch(`/url?resource=${encodeURIComponent(url)}&inc=${entity}-rels&fmt=json`)

  if (response.status === 404) {
    if (entity === 'release') {
      let barcodeMbid: string | undefined

      try {
        barcodeMbid = await checkReleaseBarcode(url)
      } catch {
        // The barcode lookup is only a fallback; without it the release just counts as missing,
        // but uncached so the next check tries again.
        return { found: false }
      }

      if (barcodeMbid) {
        // Short TTL: once the URL gets linked in MusicBrainz this should turn into a regular match.
        const result: MusicbrainzStatus = { found: true, mbid: barcodeMbid, matchedBy: 'barcode' }
        setMusicbrainzCachedPayload(cacheKey, result, MUSICBRAINZ_CACHE_TTL_MISSING_MS)
        return result
      }
    }

    const result: MusicbrainzStatus = { found: false }
    setMusicbrainzCachedPayload(cacheKey, result, MUSICBRAINZ_CACHE_TTL_MISSING_MS)
    return result
  }

  if (!response.ok) {
    throw new Error(`MusicBrainz API error ${response.status}`)
  }

  const payload = (await response.json()) as MusicbrainzUrlResponse
  const relations = payload.relations ?? []
  const found = relations.length > 0
  const mbid = found ? relations[0]?.[entity]?.id : undefined
  const result: MusicbrainzStatus = mbid ? { found, mbid, matchedBy: 'url' } : { found }
  setMusicbrainzCachedPayload(cacheKey, result, found ? MUSICBRAINZ_CACHE_TTL_FOUND_MS : MUSICBRAINZ_CACHE_TTL_MISSING_MS)

  return result
}
