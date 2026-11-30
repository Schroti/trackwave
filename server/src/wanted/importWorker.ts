// Imports finished deemix downloads into beets as soon as their MusicBrainz release is known.
// Each release is tried once; a failed import (usually no confident match) waits for a manual
// retry from the downloads page instead of being retried in a loop.

import { BeetsPathNotFoundError, importIntoBeets, isBeetsConfigured, toBeetsPath } from '../beets/client.js'
import { getDeemixDownloadLocation, getDeemixState, type DeemixQueueItem } from '../deemix/client.js'
import { getWantedReleases, setWantedReleaseImport, type WantedRelease } from '../db/syncStore.js'
import { checkMusicbrainzStatus, type MusicbrainzPriority } from '../musicbrainz/client.js'
import type { Release } from '../types.js'
import { findQueueItem, getQueueKeys, isDownloadable } from './deemixQueue.js'

const IMPORT_POLL_INTERVAL_MS = Number(process.env.BEETS_IMPORT_POLL_INTERVAL_MS ?? 30_000)
const MESSAGE_LIMIT = 2000

const importingKeys = new Set<string>()
let deemixRoot: string | null = null
let runPromise: Promise<void> | null = null
let rerunRequested = false
let importedListener: (() => void) | null = null

function releaseKey(release: Release): string {
  return `${release.provider}:${release.id}`
}

export function isImporting(release: Release): boolean {
  return importingKeys.has(releaseKey(release))
}

// Called after a run that imported at least one release, e.g. to start a library scan.
export function onReleasesImported(listener: () => void): void {
  importedListener = listener
}

// Cached MusicBrainz lookup; null while the release isn't in MusicBrainz (or the lookup failed).
export async function getReleaseMbid(release: Release, priority: MusicbrainzPriority = 'normal'): Promise<string | null> {
  try {
    const status = await checkMusicbrainzStatus(release.externalUrl, 'release', { priority })
    return status.found ? (status.mbid ?? null) : null
  } catch {
    return null
  }
}

// The folder as beets sees it, translated from deemix's own mounts.
export async function getImportPath(queueItem: DeemixQueueItem): Promise<string | null> {
  if (!queueItem.albumPath) {
    return null
  }

  try {
    deemixRoot ??= await getDeemixDownloadLocation()
  } catch {
    return null
  }

  return toBeetsPath(queueItem.albumPath, deemixRoot)
}

// The end of beets' output is where it says why it skipped a release.
function summarizeOutput(output: string): string {
  const text = output.trim()
  return text.length > MESSAGE_LIMIT ? `…${text.slice(-MESSAGE_LIMIT)}` : text
}

// Returns whether the release ended up in the library; false also when it still waits for an MBID.
async function importRelease(item: WantedRelease, queueItem: DeemixQueueItem): Promise<boolean> {
  const { release } = item
  const mbid = await getReleaseMbid(release)

  if (!mbid) {
    return false
  }

  const importPath = await getImportPath(queueItem)

  if (!importPath) {
    setWantedReleaseImport(release.provider, release.id, {
      status: 'failed',
      message: `Could not map the deemix folder ${queueItem.albumPath ?? '(unknown)'} to a beets path.`,
      path: null,
      mbid,
    })
    return false
  }

  importingKeys.add(releaseKey(release))

  try {
    const result = await importIntoBeets(importPath, mbid)

    setWantedReleaseImport(release.provider, release.id, {
      status: result.imported ? 'imported' : 'failed',
      message: result.imported ? null : summarizeOutput(result.output) || `beet import exited with ${result.exitCode}`,
      path: importPath,
      mbid,
    })

    return result.imported
  } catch (error) {
    if (error instanceof BeetsPathNotFoundError) {
      setWantedReleaseImport(release.provider, release.id, {
        status: 'failed',
        message: `${error.message} Already imported by hand?`,
        path: importPath,
        mbid,
      })
    }

    // Anything else (API unreachable, timeout) isn't stored, so the next run tries again.
    return false
  } finally {
    importingKeys.delete(releaseKey(release))
  }
}

async function runImports(): Promise<void> {
  if (!isBeetsConfigured()) {
    return
  }

  const candidates = getWantedReleases().filter((item) => isDownloadable(item.release) && !item.import)

  if (!candidates.length) {
    return
  }

  const { connection, queue } = await getDeemixState()

  if (!connection.loggedIn) {
    return
  }

  const keys = await getQueueKeys(candidates)
  let importedCount = 0

  // One at a time: the import API serializes imports anyway.
  for (const item of candidates) {
    const queueItem = findQueueItem(item, queue, keys)

    if (queueItem?.status === 'completed' && (await importRelease(item, queueItem))) {
      importedCount += 1
    }
  }

  if (importedCount) {
    importedListener?.()
  }
}

// Starts a run now, or right after the current one if a run is already going.
export function kickImportWorker(): void {
  if (runPromise) {
    rerunRequested = true
    return
  }

  runPromise = runImports()
    .catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.error('beets import run failed:', error)
    })
    .finally(() => {
      runPromise = null

      if (rerunRequested) {
        rerunRequested = false
        kickImportWorker()
      }
    })
}

export function startImportWorker(): void {
  kickImportWorker()
  setInterval(kickImportWorker, IMPORT_POLL_INTERVAL_MS)
}
