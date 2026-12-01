// Checks whether beets can fetch a release's front cover from the Cover Art Archive yet.
// Right after an upload, the archive already redirects to the files on archive.org, but those
// answer 404 until archive.org has processed them, which can take a while. The image and the
// JSON listing (index.json) become available independently, and beets' fetchart reads the
// listing to find the front image, so both have to be there. Importing earlier leaves the
// album without art, because fetchart only looks once.

import { MUSICBRAINZ_USER_AGENT } from './client.js'

const COVER_ART_ARCHIVE_BASE = 'https://coverartarchive.org'
const REQUEST_TIMEOUT_MS = 15_000

// ready: listing and image download. none: no front cover was uploaded, nothing to wait for.
// processing: uploaded, but not fully downloadable yet.
export type CoverArtState = 'ready' | 'none' | 'processing'

interface CoverArtListing {
  images?: Array<{ front?: boolean; image?: string }>
}

const headers = { 'User-Agent': MUSICBRAINZ_USER_AGENT }

function request(url: string | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
}

export async function getFrontCoverState(mbid: string): Promise<CoverArtState> {
  // Without following the redirect, a 404 here means the archive has no images for the release.
  const redirect = await request(`${COVER_ART_ARCHIVE_BASE}/release/${mbid}`, { method: 'HEAD', redirect: 'manual' })

  if (redirect.status === 404) {
    return 'none'
  }

  const location = redirect.headers.get('location')

  if (redirect.status < 300 || redirect.status >= 400 || !location) {
    throw new Error(`Cover Art Archive answered ${redirect.status}`)
  }

  const listingResponse = await request(new URL(location, COVER_ART_ARCHIVE_BASE))

  if (listingResponse.status === 404) {
    return 'processing'
  }

  if (!listingResponse.ok) {
    throw new Error(`archive.org answered ${listingResponse.status} for the cover listing`)
  }

  const listing = (await listingResponse.json()) as CoverArtListing
  const front = listing.images?.find((image) => image.front && image.image)

  // Only back covers, booklets and the like: beets would find no front cover either.
  if (!front?.image) {
    return 'none'
  }

  const image = await request(front.image.replace(/^http:/, 'https:'), { method: 'HEAD' })

  if (image.ok) {
    return 'ready'
  }

  if (image.status === 404) {
    return 'processing'
  }

  throw new Error(`archive.org answered ${image.status} for the cover image`)
}
