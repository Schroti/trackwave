import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../contexts/LanguageContext'
import { ReleaseMusicbrainzActions } from '../components/release/ReleaseMusicbrainzActions'
import { ReleaseTypeTag } from '../components/release/ReleaseTypeTag'
import { Artwork } from '../components/ui/Artwork'
import { EmptyState } from '../components/ui/EmptyState'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import { IconCheck, IconDownload, IconMusic, IconX } from '../components/ui/icons'
import type { DeemixConnectionStatus, WantedReleaseItem } from '../services/api'
import { useWantedReleasesStore } from '../store/useWantedReleasesStore'

const ACTIVE_POLL_INTERVAL_MS = 4000

function isActive(item: WantedReleaseItem): boolean {
  return item.download?.status === 'inQueue' || item.download?.status === 'downloading'
}

const chipTones = {
  neutral: 'chip-neutral',
  info: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  accent: 'bg-accent-soft text-accent-fg',
  success: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  warning: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  danger: 'bg-red-500/15 text-red-700 dark:text-red-300',
}

function statusChip(item: WantedReleaseItem, t: (key: string) => string): { label: string; tone: keyof typeof chipTones } {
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

function DeemixStatusLine({ deemix }: { deemix: DeemixConnectionStatus | null }) {
  const { t } = useLanguage()

  if (!deemix) {
    return null
  }

  const [dotClass, text] = !deemix.configured
    ? ['bg-slate-400', t('downloads.deemixNotConfigured')]
    : deemix.loggedIn
      ? ['bg-emerald-500', `${t('downloads.deemixConnected')}${deemix.userName ? ` (${deemix.userName})` : ''}`]
      : ['bg-red-500', `${deemix.reachable ? t('downloads.deemixLoginFailed') : t('downloads.deemixUnreachable')}`]

  return (
    <p
      className="mt-3 inline-flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted"
      title={deemix.error}
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {deemix.loggedIn ? (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dotClass}`} />
        ) : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
      </span>
      {text}
    </p>
  )
}

function WantedReleaseRow({ item }: { item: WantedReleaseItem }) {
  const { t } = useLanguage()
  const remove = useWantedReleasesStore((state) => state.remove)
  const { release } = item
  const chip = statusChip(item, t)
  const isDownloading = item.download?.status === 'downloading'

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
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        <span className={`chip mr-1 ${chipTones[chip.tone]}`} title={item.lastError ?? undefined}>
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
        <ReleaseMusicbrainzActions release={release} enabled />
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
  const isLoaded = useWantedReleasesStore((state) => state.isLoaded)
  const isDownloading = useWantedReleasesStore((state) => state.isDownloading)
  const refresh = useWantedReleasesStore((state) => state.refresh)
  const downloadAll = useWantedReleasesStore((state) => state.downloadAll)
  const clearCompleted = useWantedReleasesStore((state) => state.clearCompleted)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const pendingCount = items.filter((item) => item.downloadable && !item.download).length
  const completedCount = items.filter((item) => item.download?.status === 'completed').length
  const hasActive = items.some(isActive)

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Poll only while deemix is working on something from this list.
  useEffect(() => {
    if (!hasActive) {
      return
    }

    const interval = setInterval(() => void refresh(), ACTIVE_POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [hasActive, refresh])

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
        <DeemixStatusLine deemix={deemix} />
      </PageHeader>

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
