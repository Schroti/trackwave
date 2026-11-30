import { addToDeemixQueue, deemixQueueKey, type DeemixQueueItem } from '../deemix/client.js'
import { fetchDeezerAlbumTrackIds } from '../deezer/client.js'
import { markWantedReleaseQueued, type WantedRelease } from '../db/syncStore.js'
import type { Release } from '../types.js'

// deemix only takes Deezer links here (its Spotify support needs an extra plugin setup).
export function isDownloadable(release: Release): boolean {
  return release.provider === 'deezer'
}

// deemix downloads a single-track album as that track, so its queue entry carries the track id
// instead of the album id. Album details are cached, so this rarely hits Deezer.
async function getDeemixQueueKey(release: Release): Promise<string> {
  if (release.totalTracks === 1) {
    try {
      const [trackId] = await fetchDeezerAlbumTrackIds(release.id)

      if (trackId) {
        return deemixQueueKey('track', trackId)
      }
    } catch {
      // fall back to the album key below
    }
  }

  return deemixQueueKey('album', release.id)
}

export async function getQueueKeys(items: WantedRelease[]): Promise<Map<WantedRelease, string>> {
  const downloadable = items.filter((item) => isDownloadable(item.release))
  const keys = await Promise.all(downloadable.map((item) => getDeemixQueueKey(item.release)))

  return new Map(downloadable.map((item, index) => [item, keys[index]]))
}

export function findQueueItem(
  item: WantedRelease,
  queue: Map<string, DeemixQueueItem>,
  keys: Map<WantedRelease, string>,
): DeemixQueueItem | undefined {
  const key = keys.get(item)
  return key ? queue.get(key) : undefined
}

// Queues one wanted release in deemix and records the outcome on the download list.
export async function sendWantedReleaseToDeemix(release: Release): Promise<{ ok: boolean; error?: string }> {
  try {
    await addToDeemixQueue(`https://www.deezer.com/album/${release.id}`)
    markWantedReleaseQueued(release.provider, release.id, null)
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to queue release.'
    markWantedReleaseQueued(release.provider, release.id, message)
    return { ok: false, error: message }
  }
}
