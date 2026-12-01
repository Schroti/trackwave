import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../contexts/LanguageContext'
import { useMusicbrainzStatus } from '../hooks/useMusicbrainzStatus'
import { BeetsStatus } from '../components/beets/BeetsStatus'
import { DeemixStatus } from '../components/deemix/DeemixStatus'
import { ReleaseLookup } from '../components/downloads/ReleaseLookup'
import { ReleaseMusicbrainzActions } from '../components/release/ReleaseMusicbrainzActions'
import { ReleaseTypeTag } from '../components/release/ReleaseTypeTag'
import { Artwork } from '../components/ui/Artwork'
import { EmptyState } from '../components/ui/EmptyState'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import {
  IconCheck,
  IconCopy,
  IconDownload,
  IconMusic,
  IconExternal,
  IconRefresh,
  IconSettings,
  IconX,
} from '../components/ui/icons'
import type { WantedReleaseImport, WantedReleaseItem } from '../services/api'
import { useWantedReleasesStore } from '../store/useWantedReleasesStore'
import { copyToClipboard } from '../utils/clipboard'

const ACTIVE_POLL_INTERVAL_MS = 4000
// The import worker re-checks covers every few minutes, so these states change less often.
const COVER_WAIT_POLL_INTERVAL_MS = 30_000

function isActive(item: WantedReleaseItem): boolean {
  return (
    item.download?.status === 'inQueue' ||
    item.download?.status === 'downloading' ||
    item.import?.status === 'pending' ||
    item.import?.status === 'importing'
  )
}

// What to type into the beets web terminal when the automatic import didn't go through.
function importCommand(entry: WantedReleaseImport): string | null {
  if (!entry.path) {
    return null
  }

  const quotedPath = `'${entry.path.replace(/'/g, `'\\''`)}'`
  return entry.mbid ? `beet import --search-id ${entry.mbid} ${quotedPath}` : `beet import ${quotedPath}`
}

// The last line of beets' output usually says why it skipped a release.
function lastLine(text: string | null): string | null {
  const lines = (text ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
  return lines.at(-1) ?? null
}

const chipTones = {
  neutral: 'chip-neutral',
  info: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  accent: 'bg-accent-soft text-accent-fg',
  success: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  warning: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  danger: 'bg-red-500/15 text-red-700 dark:text-red-300',
}

function importChip(entry: WantedReleaseImport, t: (key: string) => string): { label: string; tone: keyof typeof chipTones } {
  switch (entry.status) {
    case 'waitingForMbid':
      return { label: t('downloads.importWaitingForMbid'), tone: 'warning' }
    case 'waitingForCover':
      return { label: t('downloads.importWaitingForCover'), tone: 'info' }
    case 'missingCover':
      return { label: t('downloads.importMissingCover'), tone: 'warning' }
    case 'pending':
      return { label: t('downloads.importPending'), tone: 'info' }
    case 'importing':
      return { label: t('downloads.importImporting'), tone: 'accent' }
    case 'imported':
      return { label: t('downloads.importImported'), tone: 'success' }
    case 'failed':
      return { label: t('downloads.importFailed'), tone: 'danger' }
    case 'incomplete':
      return { label: t('downloads.importIncomplete'), tone: 'warning' }
  }
}

function statusChip(item: WantedReleaseItem, t: (key: string) => string): { label: string; tone: keyof typeof chipTones } {
  // Once the download is through, the import state is the more useful one.
  if (item.import) {
    return importChip(item.import, t)
  }

  if (!item.downloadable) {
    return { label: t('downloads.statusNotDownloadable'), tone: 'neutral' }
  }

  switch (item.download?.status) {
    case 'inQueue':
      return { label: t('downloads.statusInQueue'), tone: 'info' }
    case 'downloading':
      return {
        label: `${t('downloads.statusDownloading')} ${Math.round(item.download.progress)}%`,
        tone: 'accent',
      }
    case 'completed':
      return { label: t('downloads.statusCompleted'), tone: 'success' }
    case 'withErrors':
      return {
        label: `${t('downloads.statusWithErrors')} (${item.download.failed})`,
        tone: 'warning',
      }
    case 'failed':
      return { label: t('downloads.statusFailed'), tone: 'danger' }
  }

  if (item.lastError) {
    return { label: t('downloads.statusError'), tone: 'danger' }
  }

  if (item.queuedAt) {
    return { label: t('downloads.statusSent'), tone: 'neutral' }
  }

  return { label: t('downloads.statusWanted'), tone: 'neutral' }
}

function WantedReleaseRow({ item }: { item: WantedReleaseItem }) {
  const { t } = useLanguage()
  const remove = useWantedReleasesStore((state) => state.remove)
  const retryImport = useWantedReleasesStore((state) => state.retryImport)
  const [isCopied, setIsCopied] = useState(false)
  const { release } = item
  // The download list is where missing releases get added to MusicBrainz, so it goes first.
  const musicbrainz = useMusicbrainzStatus(release.externalUrl, 'release', true, 'high')
  const chip = statusChip(item, t)
  const isDownloading = item.download?.status === 'downloading'
  const needsManualImport = item.import && ['failed', 'incomplete', 'waitingForMbid'].includes(item.import.status)
  const command = needsManualImport && item.import ? importCommand(item.import) : null
  const importProblem = item.import?.status === 'failed' ? lastLine(item.import.message) : null
  const missingCoverMbid = item.import?.status === 'missingCover' ? item.import.mbid : null
  const isWaitingForMbid = item.import?.status === 'waitingForMbid'
  const isInMusicbrainz = musicbrainz.status?.found === true

  // A release that just turned up in MusicBrainz (e.g. after "check again") is imported right away
  // instead of on the next worker round, and the list shows it without a reload.
  // Once per release: every list refresh brings a new release object, and the server may still
  // be waiting for its own MusicBrainz answer.
  const kickedImportFor = useRef<string | null>(null)

  useEffect(() => {
    const key = `${release.provider}:${release.id}`

    if (isWaitingForMbid && isInMusicbrainz && kickedImportFor.current !== key) {
      kickedImportFor.current = key
      void retryImport(release)
    }
  }, [isWaitingForMbid, isInMusicbrainz, release, retryImport])

  const handleCopyCommand = async () => {
    if (!command) {
      return
    }

    if (await copyToClipboard(command)) {
      setIsCopied(true)
      setTimeout(() => setIsCopied(false), 1500)
    } else {
      window.prompt(t('downloads.copyImportCommand'), command)
    }
  }

  return (
    <article className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-3">
      <Artwork
        src={release.coverUrl}
        alt=""
        fallback={<IconMusic className="h-6 w-6 opacity-60" />}
        className="h-16 w-16 shrink-0 rounded-lg"
      />
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex items-center gap-2">
          <h3 className="truncate font-display font-semibold text-fg" title={release.title}>
            {release.title}
          </h3>
          <ReleaseTypeTag type={release.type} />
        </div>
        <p className="mt-0.5 truncate text-sm text-muted">
          <Link to={`/artist/${release.artistId}`} className="font-semibold transition hover:text-accent-fg">
            {release.artistName}
          </Link>{' '}
          · {release.totalTracks} {t('release.tracks')}
        </p>
        {isDownloading && item.download ? (
          <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-hover">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${Math.max(2, Math.min(100, item.download.progress))}%` }}
            />
          </div>
        ) : null}
        {importProblem ? (
          <p className="mt-1 truncate text-xs text-red-700 dark:text-red-300" title={item.import?.message ?? undefined}>
            {importProblem}
          </p>
        ) : null}
        {missingCoverMbid ? (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t('downloads.importMissingCoverHint')}</p>
        ) : null}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        <span
          className={`chip mr-1 ${chipTones[chip.tone]}`}
          title={
            (item.import?.status === 'waitingForCover'
              ? t('downloads.importWaitingForCoverTooltip')
              : item.import
                ? item.import.message
                : item.lastError) ?? undefined
          }
        >
          {isActive(item) ? (
            <Spinner className="h-3 w-3" />
          ) : chip.tone === 'success' ? (
            <IconCheck className="h-3.5 w-3.5" />
          ) : null}
          {chip.label}
        </span>
        <a
          href={release.externalUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={t('release.openDeezer')}
          title={t('release.openDeezer')}
          className="icon-btn icon-btn-deezer"
        >
          <img src="/icons/deezer.svg" alt="" aria-hidden="true" />
        </a>
        <ReleaseMusicbrainzActions release={release} musicbrainz={musicbrainz} />
        {command ? (
          <button
            type="button"
            onClick={() => void handleCopyCommand()}
            aria-label={t('downloads.copyImportCommand')}
            title={isCopied ? t('musicbrainz.copied') : `${t('downloads.copyImportCommand')}: ${command}`}
            className="icon-btn"
          >
            {isCopied ? <IconCheck /> : <IconCopy />}
          </button>
        ) : null}
        {missingCoverMbid ? (
          <>
            <a
              href={`https://musicbrainz.org/release/${missingCoverMbid}/add-cover-art`}
              target="_blank"
              rel="noreferrer"
              aria-label={t('downloads.uploadCover')}
              title={t('downloads.uploadCover')}
              className="icon-btn"
            >
              <IconExternal />
            </a>
            <button
              type="button"
              onClick={() => void retryImport(release)}
              aria-label={t('downloads.recheckCover')}
              title={t('downloads.recheckCover')}
              className="icon-btn"
            >
              <IconRefresh />
            </button>
            <button
              type="button"
              onClick={() => void retryImport(release, true)}
              className="btn btn-sm btn-outline"
            >
              {t('downloads.importWithoutCover')}
            </button>
          </>
        ) : null}
        {item.import?.status === 'failed' ? (
          <button
            type="button"
            onClick={() => void retryImport(release)}
            aria-label={t('downloads.retryImport')}
            title={t('downloads.retryImport')}
            className="icon-btn"
          >
            <IconRefresh />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void remove(release)}
          aria-label={t('downloads.remove')}
          title={t('downloads.remove')}
          className="icon-btn hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400"
        >
          <IconX />
        </button>
      </div>
    </article>
  )
}

export function Downloads() {
  const { t } = useLanguage()
  const items = useWantedReleasesStore((state) => state.items)
  const deemix = useWantedReleasesStore((state) => state.deemix)
  const beets = useWantedReleasesStore((state) => state.beets)
  const isLoaded = useWantedReleasesStore((state) => state.isLoaded)
  const isDownloading = useWantedReleasesStore((state) => state.isDownloading)
  const refresh = useWantedReleasesStore((state) => state.refresh)
  const downloadAll = useWantedReleasesStore((state) => state.downloadAll)
  const clearCompleted = useWantedReleasesStore((state) => state.clearCompleted)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const pendingCount = items.filter((item) => item.downloadable && !item.download).length
  // With beets imports a release is only done once it is in the library.
  const completedCount = items.filter((item) =>
    beets?.configured ? item.import?.status === 'imported' : item.download?.status === 'completed',
  ).length
  const hasActive = items.some(isActive)
  const isWaitingForCover = items.some(
    (item) => item.import?.status === 'waitingForCover' || item.import?.status === 'missingCover',
  )
  const pollInterval = hasActive ? ACTIVE_POLL_INTERVAL_MS : isWaitingForCover ? COVER_WAIT_POLL_INTERVAL_MS : null

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Poll only while deemix or beets is working on something from this list (or waiting for a
  // cover, which starts the import by itself once it is there).
  useEffect(() => {
    if (!pollInterval) {
      return
    }

    const interval = setInterval(() => void refresh(), pollInterval)
    return () => clearInterval(interval)
  }, [pollInterval, refresh])

  const handleDownloadAll = async () => {
    setResult(null)

    try {
      const results = await downloadAll()
      const failed = results.filter((entry) => !entry.ok)
      const ok = results.length - failed.length

      setResult({
        ok: !failed.length,
        message: failed.length
          ? `${ok} ${t('downloads.queuedCount')}, ${failed.length} ${t('downloads.failedCount')}: ${failed
              .map((entry) => entry.error)
              .join('; ')}`
          : `${ok} ${t('downloads.queuedCount')}`,
      })
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    }
  }

  return (
    <section className="space-y-6">
      <PageHeader
        title={t('downloads.title')}
        subtitle={t('downloads.subtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void clearCompleted()}
              disabled={!completedCount}
              className="btn btn-outline"
            >
              <IconCheck />
              {t('downloads.clearCompleted')}
              {completedCount ? ` (${completedCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadAll()}
              disabled={isDownloading || !pendingCount || !deemix?.loggedIn}
              className="btn btn-primary"
            >
              {isDownloading ? <Spinner className="h-3.5 w-3.5" /> : <IconDownload />}
              {isDownloading ? t('downloads.downloading') : `${t('downloads.downloadAll')} (${pendingCount})`}
            </button>
          </>
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <DeemixStatus deemix={deemix} />
          <BeetsStatus beets={beets} />
          {deemix && !deemix.loggedIn ? (
            <Link to="/settings" className="btn btn-sm btn-outline">
              <IconSettings />
              {t('downloads.openSettings')}
            </Link>
          ) : null}
        </div>
      </PageHeader>

      <ReleaseLookup />

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      {isLoaded && !items.length ? (
        <EmptyState
          title={t('downloads.empty')}
          icon={<IconDownload className="h-6 w-6" />}
          action={
            <Link to="/" className="btn btn-outline">
              {t('downloads.browseReleases')}
            </Link>
          }
        />
      ) : null}

      <div className="space-y-3">
        {items.map((item) => (
          <WantedReleaseRow key={`${item.release.provider}-${item.release.id}`} item={item} />
        ))}
      </div>
    </section>
  )
}
