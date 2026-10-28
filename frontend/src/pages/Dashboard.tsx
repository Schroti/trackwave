import { useLanguage } from '../contexts/LanguageContext'
import { useDashboardReleases } from '../hooks/useDashboardReleases'
import { ReleaseGrid } from '../components/release/ReleaseGrid'
import { EmptyState } from '../components/ui/EmptyState'
import { seenKey, useSeenReleasesStore } from '../store/useSeenReleasesStore'
import type { Release } from '../types'

function formatWeekRange(startUtc: Date, endUtc: Date, language: 'de' | 'en'): string {
  const locale = language === 'de' ? 'de-DE' : 'en-US'
  const sameYear = startUtc.getUTCFullYear() === endUtc.getUTCFullYear()

  const startFormatter = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  })

  const endFormatter = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return `${startFormatter.format(startUtc)} - ${endFormatter.format(endUtc)}`
}

export function Dashboard() {
  const { t, language } = useLanguage()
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
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title text-3xl font-bold text-slate-900">{t('dashboard.title')}</h1>
          <p className="mt-1 text-sm text-slate-600">{t('dashboard.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setHideSeen(!hideSeen)}
            aria-pressed={hideSeen}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
              hideSeen
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
            }`}
          >
            {hideSeen ? t('dashboard.showSeen') : t('dashboard.hideSeen')}
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
          >
            {t('dashboard.refresh')}
          </button>
          <button
            type="button"
            onClick={() => void forceReloadAll()}
            disabled={isForceReloading || !hasFollowedArtists}
            className="rounded-full border border-cyan-700 px-4 py-2 text-sm font-semibold text-cyan-700 transition hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isForceReloading ? t('dashboard.forceReloading') : t('dashboard.forceReload')}
          </button>
        </div>
      </div>

      {isLoading ? <p className="text-sm text-slate-700">{t('dashboard.loading')}</p> : null}
      {error ? <p className="text-sm text-red-600">{error || t('errors.generic')}</p> : null}

      {!hasFollowedArtists ? (
        <EmptyState title={t('dashboard.noFollowed')} />
      ) : null}

      {hasFollowedArtists && !isLoading && !weekSections.length ? (
        <EmptyState title={t('dashboard.noReleases')} />
      ) : null}

      {weekSections.map((section) => {
        const unseenReleases = section.releases.filter((release) => !isReleaseSeen(release))
        const visibleReleases = hideSeen ? unseenReleases : section.releases

        return (
          <article key={section.key} className="space-y-3">
            <div className="glass-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4">
              <h2 className="text-lg font-bold text-slate-900">
                {t('dashboard.weekPrefix')} {section.isoWeek}
              </h2>
              <span className="text-sm font-semibold text-slate-600">
                {unseenReleases.length}/{section.releases.length} {t('dashboard.unseenCount')} ·{' '}
                {formatWeekRange(section.weekStartUtc, section.weekEndUtc, language)}
              </span>
            </div>
            {visibleReleases.length ? (
              <ReleaseGrid releases={visibleReleases} />
            ) : (
              <p className="px-1 text-sm text-slate-600">{t('dashboard.allSeen')}</p>
            )}
          </article>
        )
      })}

      {canLoadMoreWeeks ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={loadMoreWeeks}
            className="rounded-full border border-slate-300 bg-white px-5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-100"
          >
            {t('dashboard.loadMoreWeeks')}
          </button>
        </div>
      ) : null}
    </section>
  )
}
