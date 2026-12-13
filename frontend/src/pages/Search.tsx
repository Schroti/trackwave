import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArtistSearchResult } from '../components/artist/ArtistSearchResult'
import { BrandIcon } from '../components/ui/BrandIcon'
import { SearchBar } from '../components/ui/SearchBar'
import { EmptyState } from '../components/ui/EmptyState'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { IconSearch } from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import { useArtistSearch } from '../hooks/useArtistSearch'
import { useArtistStore } from '../store/useArtistStore'

export function Search() {
  const { t } = useLanguage()
  const [searchParams] = useSearchParams()
  // ?q= prefills the search, e.g. from a follow suggestion Deezer couldn't match by name.
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const { artists, isLoading, error } = useArtistSearch(query)
  const selectedProvider = useArtistStore((state) => state.selectedProvider)
  const hasQuery = Boolean(query.trim())

  return (
    <section className="space-y-6">
      <PageHeader title={t('search.title')} subtitle={t('search.subtitle')}>
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
          {t('search.via')}
          <span className="chip chip-neutral">
            <BrandIcon brand={selectedProvider} className="h-3 w-3" />
            {t(`provider.${selectedProvider}`)}
          </span>
          <Link to="/settings" className="text-accent-fg transition hover:underline">
            {t('actions.change')}
          </Link>
        </p>
      </PageHeader>

      <SearchBar
        label={t('search.inputLabel')}
        placeholder={t('search.placeholder')}
        value={query}
        onChange={setQuery}
        isLoading={isLoading}
        size="lg"
        autoFocus
      />

      {error ? <Notice tone="error">{error || t('errors.generic')}</Notice> : null}

      {!hasQuery ? (
        <EmptyState
          title={t('search.hintTitle')}
          description={t('search.hintDescription')}
          icon={<IconSearch className="h-6 w-6" />}
        />
      ) : null}

      {hasQuery && !isLoading && !error && !artists.length ? (
        <EmptyState title={t('search.noResults')} icon={<IconSearch className="h-6 w-6" />} />
      ) : null}

      {hasQuery && artists.length ? (
        <div className={`grid grid-cols-1 gap-3 transition-opacity md:grid-cols-2 ${isLoading ? 'opacity-60' : ''}`}>
          {artists.map((artist) => (
            <ArtistSearchResult key={artist.id} artist={artist} />
          ))}
        </div>
      ) : null}
    </section>
  )
}
