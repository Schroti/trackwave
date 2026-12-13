import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArtistList } from '../components/artist/ArtistList'
import { FollowSuggestions } from '../components/artist/FollowSuggestions'
import { SearchBar } from '../components/ui/SearchBar'
import { EmptyState } from '../components/ui/EmptyState'
import { PageHeader } from '../components/ui/PageHeader'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { IconSearch, IconUsers } from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import { useArtistStore } from '../store/useArtistStore'

type SortBy = 'followedAt' | 'name'
type Tab = 'followed' | 'suggestions'

export function MyArtists() {
  const { t } = useLanguage()
  const followedArtists = useArtistStore((state) => state.followedArtists)
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortBy>('name')
  // In the URL, so the suggestions tab survives a reload and can be linked to.
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: Tab = searchParams.get('tab') === 'suggestions' ? 'suggestions' : 'followed'
  const setTab = (next: Tab) => setSearchParams(next === 'suggestions' ? { tab: next } : {}, { replace: true })

  const visibleArtists = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    const filtered = normalizedQuery
      ? followedArtists.filter((artist) => artist.name.toLowerCase().includes(normalizedQuery))
      : followedArtists

    const sorted = [...filtered]

    if (sortBy === 'name') {
      sorted.sort((a, b) => a.name.localeCompare(b.name))
    } else {
      sorted.sort((a, b) => Date.parse(a.followedAt) - Date.parse(b.followedAt))
    }

    return sorted
  }, [followedArtists, query, sortBy])

  return (
    <section className="space-y-6">
      <PageHeader
        title={
          <>
            {t('artists.title')}
            {followedArtists.length ? (
              <span className="ml-3 align-middle font-sans text-base font-semibold text-subtle">
                {followedArtists.length} {t('artists.count')}
              </span>
            ) : null}
          </>
        }
        subtitle={t('artists.subtitle')}
      />

      <SegmentedControl<Tab>
        ariaLabel={t('suggestions.tabsLabel')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'followed', label: t('suggestions.tabFollowed') },
          { value: 'suggestions', label: t('suggestions.tabSuggestions') },
        ]}
      />

      {tab === 'suggestions' ? (
        <FollowSuggestions />
      ) : followedArtists.length ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[220px] flex-1">
              <SearchBar
                label={t('artists.searchLabel')}
                placeholder={t('artists.searchPlaceholder')}
                value={query}
                onChange={setQuery}
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted">{t('artists.sortLabel')}</span>
              <SegmentedControl<SortBy>
                ariaLabel={t('artists.sortLabel')}
                value={sortBy}
                onChange={setSortBy}
                options={[
                  { value: 'name', label: t('artists.sortByName') },
                  { value: 'followedAt', label: t('artists.sortByFollowedAt') },
                ]}
              />
            </div>
          </div>

          {visibleArtists.length ? (
            <ArtistList artists={visibleArtists} />
          ) : (
            <EmptyState title={t('artists.noResults')} icon={<IconSearch className="h-6 w-6" />} />
          )}
        </>
      ) : (
        <EmptyState
          title={t('artists.empty')}
          icon={<IconUsers className="h-6 w-6" />}
          action={
            <Link to="/search" className="btn btn-primary">
              <IconSearch />
              {t('dashboard.findArtists')}
            </Link>
          }
        />
      )}
    </section>
  )
}
