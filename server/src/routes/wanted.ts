import { Router } from 'express'
import { getBeetsStatus, isBeetsConfigured } from '../beets/client.js'
import { getDeemixState, isDeemixConfigured, type DeemixQueueItem } from '../deemix/client.js'
import {
  addWantedRelease,
  getWantedReleases,
  removeWantedRelease,
  setWantedReleaseImport,
  setWantedReleaseImportWithoutCover,
  type WantedRelease,
} from '../db/syncStore.js'
import type { ProviderId, Release } from '../types.js'
import { findQueueItem, getQueueKeys, isDownloadable, sendWantedReleaseToDeemix } from '../wanted/deemixQueue.js'
import {
  getImportPath,
  getReleaseMbid,
  forgetCoverWait,
  getCoverWaitState,
  isImporting,
  kickImportWorker,
} from '../wanted/importWorker.js'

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

type ImportViewStatus =
  | 'waitingForMbid'
  | 'waitingForCover'
  | 'missingCover'
  | 'pending'
  | 'importing'
  | 'imported'
  | 'failed'
  | 'incomplete'

interface ImportView {
  status: ImportViewStatus
  message: string | null
  // Folder and MBID as beets sees them, so the page can offer the matching manual command.
  path: string | null
  mbid: string | null
}

// null while there is nothing to import yet (or no beets import API is set up).
async function getImportView(item: WantedRelease, queueItem: DeemixQueueItem | undefined): Promise<ImportView | null> {
  if (!isBeetsConfigured() || !isDownloadable(item.release)) {
    return null
  }

  if (isImporting(item.release)) {
    return { status: 'importing', message: null, path: item.import?.path ?? null, mbid: item.import?.mbid ?? null }
  }

  if (item.import) {
    return { status: item.import.status, message: item.import.message, path: item.import.path, mbid: item.import.mbid }
  }

  if (queueItem?.status !== 'completed' && queueItem?.status !== 'withErrors') {
    return null
  }

  // The download list is waiting for this answer, so it goes ahead of other MusicBrainz lookups.
  const [mbid, path] = await Promise.all([getReleaseMbid(item.release, 'high'), getImportPath(queueItem)])

  // Partial downloads are left alone; beets would skip them anyway.
  const coverWait = getCoverWaitState(item.release)
  const status: ImportViewStatus =
    queueItem.status === 'withErrors'
      ? 'incomplete'
      : !mbid
        ? 'waitingForMbid'
        : coverWait === 'missing'
          ? 'missingCover'
          : coverWait === 'processing'
            ? 'waitingForCover'
            : 'pending'

  return { status, message: null, path, mbid }
}

function toWantedResponse(item: WantedRelease, queueItem: DeemixQueueItem | undefined, importView: ImportView | null) {
  return {
    release: item.release,
    addedAt: item.addedAt,
    queuedAt: item.queuedAt,
    lastError: item.lastError,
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
    import: importView,
  }
}

router.get('/', async (_req, res) => {
  const [{ connection, queue }, beets] = await Promise.all([getDeemixState(), getBeetsStatus()])
  const items = getWantedReleases()
  const keys = await getQueueKeys(items)
  const responseItems = []

  // Sequential, so uncached MusicBrainz lookups keep to its rate limit in order.
  for (const item of items) {
    const queueItem = findQueueItem(item, queue, keys)
    responseItems.push(toWantedResponse(item, queueItem, await getImportView(item, queueItem)))
  }

  res.json({ deemix: connection, beets, items: responseItems })
})

// download=1 also queues the release in deemix right away (used by the search/link lookup);
// a failed queue attempt is recorded on the list like with "Download all".
router.put('/:id', async (req, res) => {
  const release = req.body as unknown

  if (!isReleasePayload(release) || release.id !== String(req.params.id)) {
    res.status(400).json({ message: 'Invalid release payload.' })
    return
  }

  addWantedRelease(release)

  const queued =
    req.query.download === '1' && isDownloadable(release) && isDeemixConfigured()
      ? (await sendWantedReleaseToDeemix(release)).ok
      : false

  res.json({ provider: release.provider, releaseId: release.id, wanted: true, queued })
})

// Forgets the last import attempt (and cover check) and starts an import run right away.
// withoutCover=1 confirms importing a release that has no cover in MusicBrainz.
router.post('/:id/import', (req, res) => {
  const releaseId = String(req.params.id)
  const provider = getRequestedProvider(req.query.provider)

  if (!isBeetsConfigured()) {
    res.status(400).json({ message: 'The beets import API is not configured.' })
    return
  }

  setWantedReleaseImport(provider, releaseId, null)

  if (req.query.withoutCover === '1') {
    setWantedReleaseImportWithoutCover(provider, releaseId, true)
  }

  forgetCoverWait(provider, releaseId)
  kickImportWorker()
  res.status(202).json({ provider, releaseId, started: true })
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
    results.push({ releaseId: item.release.id, ...(await sendWantedReleaseToDeemix(item.release)) })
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
  const importsEnabled = isBeetsConfigured()
  let removed = 0

  // With imports enabled a finished download only counts as done once beets has it.
  for (const item of items) {
    const isDone = importsEnabled
      ? item.import?.status === 'imported'
      : findQueueItem(item, queue, keys)?.status === 'completed'

    if (isDone) {
      removeWantedRelease(item.release.provider, item.release.id)
      removed += 1
    }
  }

  res.json({ removed })
})

export default router
