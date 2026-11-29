import { deemixQueueKey, type DeemixQueueItem } from '../deemix/client.js'
import { fetchDeezerAlbumTrackIds } from '../deezer/client.js'
import type { WantedRelease } from '../db/syncStore.js'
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
