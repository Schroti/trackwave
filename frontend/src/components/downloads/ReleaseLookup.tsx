import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../../contexts/LanguageContext'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { lookupReleases, type ReleaseLookupItem, type ReleaseLookupResponse } from '../../services/api'
import { useArtistStore } from '../../store/useArtistStore'
import { useWantedReleasesStore } from '../../store/useWantedReleasesStore'
import { ReleaseTypeTag } from '../release/ReleaseTypeTag'
import { Artwork } from '../ui/Artwork'
import { Notice } from '../ui/Notice'
import { SearchBar } from '../ui/SearchBar'
import { Spinner } from '../ui/Spinner'
import { IconCheck, IconMusic, IconPlus } from '../ui/icons'

function LookupRow({ item }: { item: ReleaseLookupItem }) {
  const { t } = useLanguage()
  const { release, tracks } = item
  const isWanted = useWantedReleasesStore((state) => state.isWanted(release))
  const toggleWanted = useWantedReleasesStore((state) => state.toggleWanted)
  const isFollowing = useArtistStore((state) => state.isFollowing(release.artistId))

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <Artwork
        src={release.coverUrl}
        alt=""
        fallback={<IconMusic className="h-5 w-5 opacity-60" />}
        className="h-12 w-12 shrink-0 rounded-lg"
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
          </Link>
          {isFollowing ? ` · ${t('downloads.lookupFollowed')}` : ''} · {release.releaseDate.slice(0, 4)} ·{' '}
          {release.totalTracks} {t('release.tracks')}
        </p>
        {tracks.length ? (
          <p className="mt-0.5 truncate text-xs text-subtle" title={tracks.join(', ')}>
            ♪ {tracks.join(', ')}
          </p>
        ) : null}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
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
        <button
          type="button"
          onClick={() => void toggleWanted(release, { download: true })}
          aria-pressed={isWanted}
          title={isWanted ? t('downloads.remove') : undefined}
          className={`btn btn-sm ${isWanted ? 'btn-outline' : 'btn-primary'}`}
        >
          {isWanted ? <IconCheck /> : <IconPlus />}
          {isWanted ? t('downloads.lookupAdded') : t('downloads.lookupAdd')}
        </button>
      </div>
    </li>
  )
}

// Puts a release onto the download list from a pasted Deezer link or a song search, without
// following its artist first.
export function ReleaseLookup() {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query.trim())
  // Keyed by the query it answers, so a stale answer is never shown for a newer query.
  const [lookup, setLookup] = useState<{ query: string; response?: ReleaseLookupResponse; error?: string } | null>(
    null,
  )
  const [isAddingAll, setIsAddingAll] = useState(false)
  const items = useWantedReleasesStore((state) => state.items)
  const toggleWanted = useWantedReleasesStore((state) => state.toggleWanted)
  const current = lookup && lookup.query === debouncedQuery ? lookup : null
  const result = current?.response ?? null
  const error = current?.error ?? null
  const isLoading = Boolean(debouncedQuery) && !current

  useEffect(() => {
    if (!debouncedQuery) {
      return
    }

    const controller = new AbortController()

    lookupReleases(debouncedQuery, controller.signal)
      .then((response) => setLookup({ query: debouncedQuery, response }))
      .catch((lookupError: unknown) => {
        if (!controller.signal.aborted) {
          setLookup({
            query: debouncedQuery,
            error: lookupError instanceof Error ? lookupError.message : t('errors.generic'),
          })
        }
      })

    return () => controller.abort()
  }, [debouncedQuery, t])

  const isWanted = (item: ReleaseLookupItem) =>
    items.some((entry) => entry.release.provider === item.release.provider && entry.release.id === item.release.id)
  const missing = result?.items.filter((item) => !isWanted(item)) ?? []

  const handleAddAll = async () => {
    setIsAddingAll(true)

    try {
      for (const item of missing) {
        await toggleWanted(item.release, { download: true })
      }
    } finally {
      setIsAddingAll(false)
    }
  }

  return (
    <section className="card space-y-3 p-4">
      <div>
        <h2 className="font-display text-lg font-semibold text-fg">{t('downloads.lookupTitle')}</h2>
        <p className="mt-0.5 text-sm text-muted">{t('downloads.lookupHint')}</p>
      </div>

      <SearchBar
        label={t('downloads.lookupTitle')}
        placeholder={t('downloads.lookupPlaceholder')}
        value={query}
        onChange={setQuery}
        isLoading={isLoading}
      />

      {error ? <Notice tone="error">{error}</Notice> : null}

      {result && !result.items.length ? <p className="text-sm text-muted">{t('downloads.lookupNoResults')}</p> : null}

      {result?.kind === 'playlist' && result.items.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <span className="text-sm font-semibold text-muted">
            {result.items.length} {t('downloads.lookupFromPlaylist')}
          </span>
          <button
            type="button"
            onClick={() => void handleAddAll()}
            disabled={isAddingAll || !missing.length}
            className="btn btn-sm btn-primary"
          >
            {isAddingAll ? <Spinner className="h-3.5 w-3.5" /> : <IconPlus />}
            {t('downloads.lookupAddAll')}
            {missing.length ? ` (${missing.length})` : ''}
          </button>
        </div>
      ) : null}

      {result?.items.length ? (
        <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto">
          {result.items.map((item) => (
            <LookupRow key={`${item.release.provider}-${item.release.id}`} item={item} />
          ))}
        </ul>
      ) : null}
    </section>
  )
}
