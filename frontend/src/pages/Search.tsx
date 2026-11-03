import { useState } from 'react'
import { ArtistSearchResult } from '../components/artist/ArtistSearchResult'
import { SearchBar } from '../components/ui/SearchBar'
import { EmptyState } from '../components/ui/EmptyState'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { IconSearch } from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import { useArtistSearch } from '../hooks/useArtistSearch'

export function Search() {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const { artists, isLoading, error } = useArtistSearch(query)
  const hasQuery = Boolean(query.trim())

  return (
    <section className="space-y-6">
      <PageHeader title={t('search.title')} subtitle={t('search.subtitle')} />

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
