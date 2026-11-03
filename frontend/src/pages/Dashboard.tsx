import { Link } from 'react-router-dom'
import { useLanguage } from '../contexts/LanguageContext'
import { useDashboardReleases } from '../hooks/useDashboardReleases'
import { ReleaseGrid, ReleaseGridSkeleton } from '../components/release/ReleaseGrid'
import { EmptyState } from '../components/ui/EmptyState'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { IconCheck, IconEye, IconEyeOff, IconMusic, IconRefresh, IconSearch, IconSync } from '../components/ui/icons'
import { seenKey, useSeenReleasesStore } from '../store/useSeenReleasesStore'
import type { Release } from '../types'

function formatWeekRange(startUtc: Date, endUtc: Date, locale: string): string {
  const sameYear = startUtc.getUTCFullYear() === endUtc.getUTCFullYear()

  const startFormatter = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  })

  const endFormatter = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return `${startFormatter.format(startUtc)} – ${endFormatter.format(endUtc)}`
}

export function Dashboard() {
  const { t, locale } = useLanguage()
  const {
    weekSections,
    hasFollowedArtists,
    isLoading,
    isForceReloading,
    error,
    refresh,
    forceReloadAll,
    canLoadMoreWeeks,
    loadMoreWeeks,
  } =
    useDashboardReleases()
  const seenKeys = useSeenReleasesStore((state) => state.seenKeys)
  const hideSeen = useSeenReleasesStore((state) => state.hideSeen)
  const setHideSeen = useSeenReleasesStore((state) => state.setHideSeen)
  const isReleaseSeen = (release: Release) => Boolean(seenKeys[seenKey(release.provider, release.id)])

  return (
    <section className="space-y-8">
      <PageHeader
        title={t('dashboard.title')}
        subtitle={t('dashboard.subtitle')}
        actions={
          <>
            <button
              type="button"
              onClick={() => setHideSeen(!hideSeen)}
              aria-pressed={hideSeen}
              className={`btn ${hideSeen ? 'btn-success' : 'btn-outline'}`}
            >
              {hideSeen ? <IconEye /> : <IconEyeOff />}
              {hideSeen ? t('dashboard.showSeen') : t('dashboard.hideSeen')}
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={isLoading}
              aria-label={t('dashboard.refresh')}
              title={t('dashboard.refresh')}
              className="btn btn-ink"
            >
              <IconRefresh className={isLoading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">{t('dashboard.refresh')}</span>
            </button>
            <button
              type="button"
              onClick={() => void forceReloadAll()}
              disabled={isForceReloading || !hasFollowedArtists}
              aria-label={t('dashboard.forceReload')}
              title={t('dashboard.forceReload')}
              className="btn btn-accent-outline"
            >
              <IconSync className={isForceReloading ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">
                {isForceReloading ? t('dashboard.forceReloading') : t('dashboard.forceReload')}
              </span>
            </button>
          </>
        }
      />

      {error ? <Notice tone="error">{error || t('errors.generic')}</Notice> : null}

      {!hasFollowedArtists ? (
        <EmptyState
          title={t('dashboard.noFollowed')}
          icon={<IconMusic className="h-6 w-6" />}
          action={
            <Link to="/search" className="btn btn-primary">
              <IconSearch />
              {t('dashboard.findArtists')}
            </Link>
          }
        />
      ) : null}

      {hasFollowedArtists && isLoading && !weekSections.length ? (
        <div className="space-y-4" role="status" aria-label={t('dashboard.loading')}>
          <div className="skeleton h-7 w-40 rounded-full" />
          <ReleaseGridSkeleton />
        </div>
      ) : null}

      {hasFollowedArtists && !isLoading && !weekSections.length ? (
        <EmptyState title={t('dashboard.noReleases')} icon={<IconMusic className="h-6 w-6" />} />
      ) : null}

      {weekSections.map((section) => {
        const unseenReleases = section.releases.filter((release) => !isReleaseSeen(release))
        const visibleReleases = hideSeen ? unseenReleases : section.releases
        const allSeen = unseenReleases.length === 0

        return (
          <article key={section.key} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="font-display text-xl font-semibold text-fg">
                  {t('dashboard.weekPrefix')} {section.isoWeek}
                </h2>
                <span className="text-sm text-subtle">
                  {formatWeekRange(section.weekStartUtc, section.weekEndUtc, locale)}
                </span>
              </div>
              <span
                className={`chip ${
                  allSeen
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-accent-soft text-accent-fg'
                }`}
              >
                {allSeen ? <IconCheck className="h-3.5 w-3.5" /> : null}
                {unseenReleases.length}/{section.releases.length} {t('dashboard.unseenCount')}
              </span>
            </div>
            {visibleReleases.length ? (
              <ReleaseGrid releases={visibleReleases} />
            ) : (
              <p className="flex items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-3 text-sm text-muted">
                <IconCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {t('dashboard.allSeen')}
              </p>
            )}
          </article>
        )
      })}

      {canLoadMoreWeeks ? (
        <div className="flex justify-center pt-2">
          <button type="button" onClick={loadMoreWeeks} className="btn btn-outline">
            {t('dashboard.loadMoreWeeks')}
          </button>
        </div>
      ) : null}
    </section>
  )
}
