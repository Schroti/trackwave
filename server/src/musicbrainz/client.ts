import { getMusicbrainzCachedPayload, setMusicbrainzCachedPayload } from '../cache/musicbrainzCache.js'
import { fetchDeezerAlbumUpc } from '../deezer/client.js'

const MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2'
const MUSICBRAINZ_REQUEST_SLOT_MS = Number(process.env.MUSICBRAINZ_REQUEST_SLOT_MS ?? 1100)
export const MUSICBRAINZ_USER_AGENT =process.env.MUSICBRAINZ_CONTACT || 'Trackwave/1.0 ( contact-not-configured )'
const MUSICBRAINZ_CACHE_TTL_FOUND_MS = Number(process.env.MUSICBRAINZ_CACHE_TTL_FOUND_MS ?? 30 * 24 * 60 * 60 * 1000)
const MUSICBRAINZ_CACHE_TTL_MISSING_MS = Number(process.env.MUSICBRAINZ_CACHE_TTL_MISSING_MS ?? 24 * 60 * 60 * 1000)

// MusicBrainz asks to back off when it answers 503; one retry after this pause.
const MUSICBRAINZ_RETRY_DELAY_MS = 3000

export type MusicbrainzEntity = 'release' | 'artist'
// 'high' goes before everything else in the queue, e.g. the download list or a manual recheck.
export type MusicbrainzPriority = 'high' | 'normal'

export interface MusicbrainzStatus {
  found: boolean
  mbid?: string
  // 'barcode': the release exists in MusicBrainz but has no relation to this URL yet.
  matchedBy?: 'url' | 'barcode'
}

interface CheckMusicbrainzStatusOptions {
  refresh?: boolean
  priority?: MusicbrainzPriority
  // Aborted when the caller doesn't need the answer anymore (e.g. the page was left).
  signal?: AbortSignal
}

// Shared by everyone waiting for the same status, so it can be upgraded or dropped while queued.
interface RequestContext {
  priority: MusicbrainzPriority
  signal: AbortSignal
}

interface QueuedRequest {
  context: RequestContext
  start: () => void
  cancel: () => void
}

class RequestCancelledError extends Error {}

const queue: QueuedRequest[] = []
let nextAllowedRequestAt = 0
let isPumping = false

const inFlight = new Map<string, { promise: Promise<MusicbrainzStatus>; context: RequestContext; waiters: number; controller: AbortController }>()

function takeNextRequest(): QueuedRequest | undefined {
  const index = queue.findIndex((request) => request.context.priority === 'high')
  return queue.splice(index === -1 ? 0 : index, 1)[0]
}

// One request per slot; requests nobody waits for anymore are dropped without using a slot.
async function pumpQueue(): Promise<void> {
  if (isPumping) {
    return
  }

  isPumping = true

  try {
    while (queue.length) {
      const next = takeNextRequest()!

      if (next.context.signal.aborted) {
        next.cancel()
        continue
      }

      const waitMs = nextAllowedRequestAt - Date.now()

      if (waitMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs))
      }

      // It may have been cancelled during the wait; a waiting high-priority request doesn't jump it
      // here, the slot is short enough.
      if (next.context.signal.aborted) {
        next.cancel()
        continue
      }

      nextAllowedRequestAt = Date.now() + MUSICBRAINZ_REQUEST_SLOT_MS
      next.start()
    }
  } finally {
    isPumping = false
  }
}

function scheduleMusicbrainzRequest<T>(context: RequestContext, request: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queue.push({
      context,
      start: () => {
        request().then(resolve, reject)
      },
      cancel: () => reject(new RequestCancelledError('MusicBrainz request no longer needed.')),
    })
    void pumpQueue()
  })
}

async function musicbrainzFetch(path: string, context: RequestContext): Promise<Response> {
  const send = () =>
    scheduleMusicbrainzRequest(context, () =>
      fetch(`${MUSICBRAINZ_API_BASE}${path}`, { headers: { 'User-Agent': MUSICBRAINZ_USER_AGENT } }),
    )
  const response = await send()

  if (response.status !== 503 && response.status !== 429) {
    return response
  }

  await new Promise<void>((resolve) => setTimeout(resolve, MUSICBRAINZ_RETRY_DELAY_MS))
  return send()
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

function parseDeezerAlbumId(url: string): string | undefined {
  return /deezer\.com\/(?:[a-z]{2}\/)?album\/(\d+)/i.exec(url)?.[1]
}

// Deezer and MusicBrainz don't always agree on leading zeros (EAN-13 vs. UPC-A).
function normalizeBarcode(value: string): string {
  return value.replace(/^0+/, '')
}

async function findReleaseByBarcode(upc: string, context: RequestContext): Promise<string | undefined> {
  const normalized = normalizeBarcode(upc)

  if (!normalized) {
    return undefined
  }

  const variants = [...new Set([upc, normalized, `0${normalized}`])]
  const query = variants.map((variant) => `barcode:${variant}`).join(' OR ')
  const response = await musicbrainzFetch(`/release?query=${encodeURIComponent(query)}&limit=5&fmt=json`, context)

  if (!response.ok) {
    throw new Error(`MusicBrainz API error ${response.status}`)
  }

  const payload = (await response.json()) as MusicbrainzReleaseSearchResponse
  const match = (payload.releases ?? []).find(
    (release) => release.barcode && normalizeBarcode(release.barcode) === normalized,
  )

  return match?.id
}

async function checkReleaseBarcode(url: string, context: RequestContext): Promise<string | undefined> {
  const albumId = parseDeezerAlbumId(url)

  if (!albumId) {
    return undefined
  }

  const upc = await fetchDeezerAlbumUpc(albumId)
  return upc ? findReleaseByBarcode(upc, context) : undefined
}

// Callers asking for the same status while it is being looked up share one lookup. It is dropped
// from the queue once every caller that passed a signal is gone and no caller without one waits.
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

  let entry = inFlight.get(cacheKey)

  if (!entry) {
    const controller = new AbortController()
    const context: RequestContext = { priority: options.priority ?? 'normal', signal: controller.signal }
    const promise = lookupMusicbrainzStatus(url, entity, context).finally(() => {
      if (inFlight.get(cacheKey)?.promise === promise) {
        inFlight.delete(cacheKey)
      }
    })

    entry = { promise, context, waiters: 0, controller }
    inFlight.set(cacheKey, entry)
  }

  const shared = entry
  shared.waiters += 1

  if (options.priority === 'high') {
    shared.context.priority = 'high'
  }

  if (options.signal) {
    options.signal.addEventListener(
      'abort',
      () => {
        shared.waiters -= 1

        if (shared.waiters === 0) {
          shared.controller.abort()
        }
      },
      { once: true },
    )
  } else {
    // Callers without a signal always want the answer, so the lookup is never dropped.
    shared.waiters = Number.POSITIVE_INFINITY
  }

  return shared.promise
}

async function lookupMusicbrainzStatus(
  url: string,
  entity: MusicbrainzEntity,
  context: RequestContext,
): Promise<MusicbrainzStatus> {
  const cacheKey = `${entity}:${url}`
  const response = await musicbrainzFetch(
    `/url?resource=${encodeURIComponent(url)}&inc=${entity}-rels&fmt=json`,
    context,
  )

  if (response.status === 404) {
    if (entity === 'release') {
      let barcodeMbid: string | undefined

      try {
        barcodeMbid = await checkReleaseBarcode(url, context)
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
