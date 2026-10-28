import { useEffect, useState } from 'react'
import { useLanguage } from '../contexts/LanguageContext'
import { ReleaseMusicbrainzActions } from '../components/release/ReleaseMusicbrainzActions'
import { ReleaseTypeTag } from '../components/release/ReleaseTypeTag'
import { EmptyState } from '../components/ui/EmptyState'
import type { DeemixConnectionStatus, WantedReleaseItem } from '../services/api'
import { useWantedReleasesStore } from '../store/useWantedReleasesStore'

const ACTIVE_POLL_INTERVAL_MS = 4000

function isActive(item: WantedReleaseItem): boolean {
  return item.download?.status === 'inQueue' || item.download?.status === 'downloading'
}

function statusChip(item: WantedReleaseItem, t: (key: string) => string): { label: string; className: string } {
  const neutral = 'border border-slate-300 bg-white text-slate-700 dark-border-primary'

  if (!item.downloadable) {
    return { label: t('downloads.statusNotDownloadable'), className: neutral }
  }

  switch (item.download?.status) {
    case 'inQueue':
      return { label: t('downloads.statusInQueue'), className: 'bg-sky-600 text-white' }
    case 'downloading':
      return {
        label: `${t('downloads.statusDownloading')} ${Math.round(item.download.progress)}%`,
        className: 'bg-cyan-700 text-white',
      }
    case 'completed':
      return { label: t('downloads.statusCompleted'), className: 'bg-emerald-600 text-white' }
    case 'withErrors':
      return {
        label: `${t('downloads.statusWithErrors')} (${item.download.failed})`,
        className: 'bg-amber-600 text-white',
      }
    case 'failed':
      return { label: t('downloads.statusFailed'), className: 'bg-red-600 text-white' }
  }

  if (item.lastError) {
    return { label: t('downloads.statusError'), className: 'bg-red-600 text-white' }
  }

  if (item.queuedAt) {
    return { label: t('downloads.statusSent'), className: neutral }
  }

  return { label: t('downloads.statusWanted'), className: neutral }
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
    <p className="flex items-center gap-2 text-sm text-slate-600" title={deemix.error}>
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${dotClass}`} aria-hidden="true" />
      {text}
    </p>
  )
}

function WantedReleaseRow({ item }: { item: WantedReleaseItem }) {
  const { t } = useLanguage()
  const remove = useWantedReleasesStore((state) => state.remove)
  const { release } = item
  const chip = statusChip(item, t)

  return (
    <article className="glass-panel flex flex-wrap items-center gap-4 rounded-2xl p-3">
      {release.coverUrl ? (
        <img src={release.coverUrl} alt="" className="h-16 w-16 rounded-lg object-cover" loading="lazy" />
      ) : (
        <div className="h-16 w-16 rounded-lg bg-slate-200" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="truncate font-semibold text-slate-900">{release.title}</h3>
          <ReleaseTypeTag type={release.type} />
        </div>
        <p className="truncate text-sm text-slate-600">
          {release.artistName} · {release.totalTracks} {t('release.tracks')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={release.externalUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={t('release.openDeezer')}
          title={t('release.openDeezer')}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-700 text-white hover:bg-cyan-600"
        >
          <img src="/icons/deezer.svg" alt="" aria-hidden="true" className="h-5 w-5" />
        </a>
        <ReleaseMusicbrainzActions release={release} enabled />
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${chip.className}`}
          title={item.lastError ?? undefined}
        >
          {chip.label}
        </span>
        <button
          type="button"
          onClick={() => void remove(release)}
          aria-label={t('downloads.remove')}
          title={t('downloads.remove')}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark-border-primary"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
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
  const [resultMessage, setResultMessage] = useState<string | null>(null)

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
    setResultMessage(null)

    try {
      const results = await downloadAll()
      const failed = results.filter((result) => !result.ok)
      const ok = results.length - failed.length

      setResultMessage(
        failed.length
          ? `${ok} ${t('downloads.queuedCount')}, ${failed.length} ${t('downloads.failedCount')}: ${failed
              .map((result) => result.error)
              .join('; ')}`
          : `${ok} ${t('downloads.queuedCount')}`,
      )
    } catch (error) {
      setResultMessage(error instanceof Error ? error.message : t('errors.generic'))
    }
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title text-3xl font-bold text-slate-900">{t('downloads.title')}</h1>
          <p className="mt-1 text-sm text-slate-600">{t('downloads.subtitle')}</p>
          <div className="mt-2">
            <DeemixStatusLine deemix={deemix} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void clearCompleted()}
            disabled={!completedCount}
            className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {t('downloads.clearCompleted')}
            {completedCount ? ` (${completedCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadAll()}
            disabled={isDownloading || !pendingCount || !deemix?.loggedIn}
            className="rounded-full bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDownloading ? t('downloads.downloading') : `${t('downloads.downloadAll')} (${pendingCount})`}
          </button>
        </div>
      </div>

      {resultMessage ? <p className="text-sm text-slate-700">{resultMessage}</p> : null}

      {isLoaded && !items.length ? <EmptyState title={t('downloads.empty')} /> : null}

      <div className="space-y-3">
        {items.map((item) => (
          <WantedReleaseRow key={`${item.release.provider}-${item.release.id}`} item={item} />
        ))}
      </div>
    </section>
  )
}
