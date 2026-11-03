import { Router } from 'express'
import {
  addToDeemixQueue,
  deemixQueueKey,
  getDeemixState,
  isDeemixConfigured,
  type DeemixQueueItem,
} from '../deemix/client.js'
import { fetchDeezerAlbumTrackIds } from '../deezer/client.js'
import {
  addWantedRelease,
  getWantedReleases,
  markWantedReleaseQueued,
  removeWantedRelease,
  type WantedRelease,
} from '../db/syncStore.js'
import type { ProviderId, Release } from '../types.js'

const router = Router()

function getRequestedProvider(value: unknown): ProviderId {
  return String(value ?? '').toLowerCase() === 'spotify' ? 'spotify' : 'deezer'
}

function isReleasePayload(value: unknown): value is Release {
  if (!value || typeof value !== 'object') {
    return false
  }

  const release = value as Partial<Release>

  return (
    typeof release.id === 'string' &&
    typeof release.title === 'string' &&
    typeof release.artistName === 'string' &&
    (release.provider === 'deezer' || release.provider === 'spotify')
  )
}

// deemix only takes Deezer links here (its Spotify support needs an extra plugin setup).
function isDownloadable(release: Release): boolean {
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

function findQueueItem(item: WantedRelease, queue: Map<string, DeemixQueueItem>, keys: Map<WantedRelease, string>) {
  const key = keys.get(item)
  return key ? queue.get(key) : undefined
}

async function getQueueKeys(items: WantedRelease[]): Promise<Map<WantedRelease, string>> {
  const downloadable = items.filter((item) => isDownloadable(item.release))
  const keys = await Promise.all(downloadable.map((item) => getDeemixQueueKey(item.release)))

  return new Map(downloadable.map((item, index) => [item, keys[index]]))
}

function toWantedResponse(item: WantedRelease, queueItem: DeemixQueueItem | undefined) {
  return {
    ...item,
    downloadable: isDownloadable(item.release),
    download: queueItem
      ? {
          status: queueItem.status,
          progress: queueItem.progress,
          downloaded: queueItem.downloaded,
          failed: queueItem.failed,
          size: queueItem.size,
        }
      : null,
  }
}

router.get('/', async (_req, res) => {
  const { connection, queue } = await getDeemixState()
  const items = getWantedReleases()
  const keys = await getQueueKeys(items)

  res.json({
    deemix: connection,
    items: items.map((item) => toWantedResponse(item, findQueueItem(item, queue, keys))),
  })
})

router.put('/:id', (req, res) => {
  const release = req.body as unknown

  if (!isReleasePayload(release) || release.id !== String(req.params.id)) {
    res.status(400).json({ message: 'Invalid release payload.' })
    return
  }

  addWantedRelease(release)
  res.json({ provider: release.provider, releaseId: release.id, wanted: true })
})

router.delete('/:id', (req, res) => {
  const releaseId = String(req.params.id)
  const provider = getRequestedProvider(req.query.provider)

  removeWantedRelease(provider, releaseId)
  res.json({ provider, releaseId, wanted: false })
})

// Queues every wanted Deezer release that deemix doesn't know yet; failed items stay in deemix's
// own queue and are retried there.
router.post('/download', async (_req, res) => {
  if (!isDeemixConfigured()) {
    res.status(400).json({ message: 'deemix is not configured (set its URL in the settings).' })
    return
  }

  const { connection, queue } = await getDeemixState()

  if (!connection.loggedIn) {
    res.status(502).json({ message: connection.error ?? 'deemix is not reachable.' })
    return
  }

  const items = getWantedReleases()
  const keys = await getQueueKeys(items)
  const pending = items.filter((item) => isDownloadable(item.release) && !findQueueItem(item, queue, keys))
  const results: Array<{ releaseId: string; ok: boolean; error?: string }> = []

  // One after another: deemix resolves each link against Deezer before queueing it.
  for (const item of pending) {
    try {
      await addToDeemixQueue(`https://www.deezer.com/album/${item.release.id}`)
      markWantedReleaseQueued(item.release.provider, item.release.id, null)
      results.push({ releaseId: item.release.id, ok: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to queue release.'
      markWantedReleaseQueued(item.release.provider, item.release.id, message)
      results.push({ releaseId: item.release.id, ok: false, error: message })
    }
  }

  res.json({ results })
})

router.delete('/', async (req, res) => {
  if (req.query.status !== 'completed') {
    res.status(400).json({ message: 'Only status=completed can be cleared.' })
    return
  }

  const { queue } = await getDeemixState()
  const items = getWantedReleases()
  const keys = await getQueueKeys(items)
  let removed = 0

  for (const item of items) {
    if (findQueueItem(item, queue, keys)?.status === 'completed') {
      removeWantedRelease(item.release.provider, item.release.id)
      removed += 1
    }
  }

  res.json({ removed })
})

export default router
