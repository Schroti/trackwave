// Checks whether a release's front cover can be downloaded from the Cover Art Archive yet.
// Right after an upload, the archive already lists the image but archive.org still answers 404
// until it has processed the file, which can take a while. Importing in that window leaves the
// album without art, because beets' fetchart only looks once.

import { MUSICBRAINZ_USER_AGENT } from './client.js'

const COVER_ART_ARCHIVE_BASE = 'https://coverartarchive.org'
const REQUEST_TIMEOUT_MS = 15_000

// ready: the image downloads. none: no front cover was uploaded, so there is nothing to wait for.
// processing: uploaded, but not downloadable yet.
export type CoverArtState = 'ready' | 'none' | 'processing'

export async function getFrontCoverState(mbid: string): Promise<CoverArtState> {
  const headers = { 'User-Agent': MUSICBRAINZ_USER_AGENT }
  const listing = await fetch(`${COVER_ART_ARCHIVE_BASE}/release/${mbid}/front`, {
    method: 'HEAD',
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (listing.status === 404) {
    return 'none'
  }

  const location = listing.headers.get('location')

  if (listing.status < 300 || listing.status >= 400 || !location) {
    throw new Error(`Cover Art Archive answered ${listing.status}`)
  }

  const image = await fetch(new URL(location, COVER_ART_ARCHIVE_BASE), {
    method: 'HEAD',
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (image.ok) {
    return 'ready'
  }

  if (image.status === 404) {
    return 'processing'
  }

  throw new Error(`archive.org answered ${image.status}`)
}
