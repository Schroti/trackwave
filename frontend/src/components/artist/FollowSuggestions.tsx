import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../../contexts/LanguageContext'
import { fill } from '../../i18n/fill'
import {
  fetchFollowSuggestions,
  ignoreFollowSuggestion,
  restoreFollowSuggestion,
  type FollowSuggestion,
  type FollowSuggestionIgnore,
  type FollowSuggestionsResponse,
} from '../../services/api'
import { useArtistStore } from '../../store/useArtistStore'
import { Artwork } from '../ui/Artwork'
import { EmptyState } from '../ui/EmptyState'
import { FollowButton } from '../ui/FollowButton'
import { Notice } from '../ui/Notice'
import { Spinner } from '../ui/Spinner'
import { IconEyeOff, IconLibrary, IconRefresh, IconSparkles } from '../ui/icons'

interface SuggestionCardProps {
  suggestion: FollowSuggestion
  onFollow: () => Promise<void>
  onIgnore: () => Promise<void>
}

function SuggestionCard({ suggestion, onFollow, onIgnore }: SuggestionCardProps) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState<'follow' | 'ignore' | null>(null)
  const { artist, library, recent } = suggestion

  const run = async (action: 'follow' | 'ignore', request: () => Promise<void>) => {
    setBusy(action)

    try {
      await request()
    } finally {
      setBusy(null)
    }
  }

  const facts = [
    library ? (library.albums === 1 ? t('suggestions.album') : fill(t('suggestions.albums'), { count: library.albums })) : null,
    library?.songs ? fill(t('suggestions.songs'), { count: library.songs }) : null,
    recent ? fill(t('suggestions.plays'), { count: recent.scrobbles }) : null,
  ].filter(Boolean)
  const searchLink = `/search?q=${encodeURIComponent(suggestion.name)}`

  return (
    <article className="card relative p-3 transition hover:border-line-strong">
      <div className="flex items-center gap-4">
        <Artwork
          src={artist?.imageUrl}
          alt=""
          fallback={<span className="font-display text-lg font-bold">{suggestion.name.slice(0, 2).toUpperCase()}</span>}
          className="h-16 w-16 shrink-0 rounded-xl"
        />

        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-base font-semibold text-fg">
            {artist ? (
              <Link
                to={`/artist/${artist.id}`}
                className="rounded-sm after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:text-accent-fg"
              >
                {suggestion.name}
              </Link>
            ) : (
              suggestion.name
            )}
          </h3>
          <p className="mt-0.5 truncate text-sm text-muted">{facts.join(' · ')}</p>
          {!artist || !suggestion.exactMatch ? (
            <p className="relative mt-0.5 truncate text-xs text-amber-700 dark:text-amber-300">
              {artist ? fill(t('suggestions.otherDeezerName'), { name: artist.name }) : t('suggestions.noDeezerMatch')}
              {' · '}
              <Link to={searchLink} className="font-semibold underline-offset-2 hover:underline">
                {t('suggestions.searchManually')}
              </Link>
            </p>
          ) : null}
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className="icon-btn"
            title={t('suggestions.ignore')}
            aria-label={t('suggestions.ignore')}
            disabled={busy !== null}
            onClick={() => void run('ignore', onIgnore)}
          >
            {busy === 'ignore' ? <Spinner className="h-3.5 w-3.5" /> : <IconEyeOff className="h-4 w-4" />}
          </button>
          {artist ? (
            <FollowButton
              isFollowing={false}
              size="sm"
              isLoading={busy === 'follow'}
              onClick={() => void run('follow', onFollow)}
            />
          ) : null}
        </div>
      </div>
      {library && recent && library.albums > 0 ? (
        <span className="chip chip-neutral relative mt-2 text-[11px]">{t('suggestions.both')}</span>
      ) : null}
    </article>
  )
}

interface SuggestionSectionProps {
  title: string
  hint: string
  icon: ReactNode
  suggestions: FollowSuggestion[]
  emptyText: string
  onFollow: (suggestion: FollowSuggestion) => Promise<void>
  onIgnore: (suggestion: FollowSuggestion) => Promise<void>
}

function SuggestionSection({ title, hint, icon, suggestions, emptyText, onFollow, onIgnore }: SuggestionSectionProps) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-fg">
          <span className="text-accent-fg">{icon}</span>
          {title}
          <span className="font-sans text-sm font-semibold text-subtle">{suggestions.length}</span>
        </h2>
        <p className="text-sm text-muted">{hint}</p>
      </div>
      {suggestions.length ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {suggestions.map((suggestion) => (
            <SuggestionCard
              key={suggestion.key}
              suggestion={suggestion}
              onFollow={() => onFollow(suggestion)}
              onIgnore={() => onIgnore(suggestion)}
            />
          ))}
        </div>
      ) : (
        <p className="text-sm text-subtle">{emptyText}</p>
      )}
    </section>
  )
}

function IgnoredList({ ignored, onRestore }: { ignored: FollowSuggestionIgnore[]; onRestore: (key: string) => void }) {
  const { t } = useLanguage()

  return (
    <details className="card p-4">
      <summary className="cursor-pointer text-sm font-semibold text-muted">
        {fill(t('suggestions.ignoredTitle'), { count: ignored.length })}
      </summary>
      {ignored.length ? (
        <ul className="mt-3 divide-y divide-line">
          {ignored.map((entry) => (
            <li key={entry.key} className="flex items-center justify-between gap-3 py-2">
              <span className="truncate text-sm text-fg">{entry.name}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onRestore(entry.key)}>
                {t('suggestions.restore')}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-subtle">{t('suggestions.ignoredEmpty')}</p>
      )}
    </details>
  )
}

export function FollowSuggestions() {
  const { t } = useLanguage()
  const followArtist = useArtistStore((state) => state.followArtist)
  const [data, setData] = useState<FollowSuggestionsResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const showError = useCallback(
    (requestError: unknown) => setError(requestError instanceof Error ? requestError.message : t('errors.generic')),
    [t],
  )

  const reload = async () => {
    setIsLoading(true)
    setError(null)

    try {
      setData(await fetchFollowSuggestions())
    } catch (requestError) {
      showError(requestError)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let active = true

    fetchFollowSuggestions()
      .then((result) => active && setData(result))
      .catch((requestError: unknown) => active && showError(requestError))
      .finally(() => active && setIsLoading(false))

    return () => {
      active = false
    }
  }, [showError])

  // Drops an artist from both lists without reloading everything.
  const removeSuggestion = (key: string) =>
    setData((current) =>
      current
        ? {
            ...current,
            library: current.library.filter((entry) => entry.key !== key),
            recent: current.recent.filter((entry) => entry.key !== key),
          }
        : current,
    )

  const handleFollow = async (suggestion: FollowSuggestion) => {
    if (!suggestion.artist) {
      return
    }

    try {
      await followArtist({ ...suggestion.artist, followedAt: new Date().toISOString() })
      removeSuggestion(suggestion.key)
    } catch (requestError) {
      showError(requestError)
    }
  }

  const handleIgnore = async (suggestion: FollowSuggestion) => {
    try {
      const ignored = await ignoreFollowSuggestion(suggestion.name)
      removeSuggestion(suggestion.key)
      setData((current) => (current ? { ...current, ignored } : current))
    } catch (requestError) {
      showError(requestError)
    }
  }

  // Reloads, so the artist shows up in the lists again right away.
  const handleRestore = async (key: string) => {
    try {
      await restoreFollowSuggestion(key)
      await reload()
    } catch (requestError) {
      showError(requestError)
    }
  }

  if (isLoading && !data) {
    return (
      <div className="flex items-center gap-3 py-10 text-sm text-muted">
        <Spinner className="h-4 w-4" />
        {t('suggestions.loading')}
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t('suggestions.intro')}</p>
        <button type="button" className="btn btn-outline btn-sm" disabled={isLoading} onClick={() => void reload()}>
          {isLoading ? <Spinner className="h-3.5 w-3.5" /> : <IconRefresh />}
          {t('suggestions.reload')}
        </button>
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {data?.errors.length ? (
        <Notice tone="error">
          {t('suggestions.sourceErrors')} {data.errors.join(', ')}
        </Notice>
      ) : null}

      {data ? (
        <>
          {data.navidromeConfigured ? (
            <SuggestionSection
              title={t('suggestions.libraryTitle')}
              hint={t('suggestions.libraryHint')}
              icon={<IconLibrary />}
              suggestions={data.library}
              emptyText={t('suggestions.libraryEmpty')}
              onFollow={handleFollow}
              onIgnore={handleIgnore}
            />
          ) : (
            <Notice>{t('suggestions.navidromeMissing')}</Notice>
          )}

          {data.malojaConfigured ? (
            <SuggestionSection
              title={t('suggestions.recentTitle')}
              hint={fill(t('suggestions.recentHint'), { days: data.recentDays })}
              icon={<IconSparkles />}
              suggestions={data.recent}
              emptyText={t('suggestions.recentEmpty')}
              onFollow={handleFollow}
              onIgnore={handleIgnore}
            />
          ) : (
            <Notice>{t('suggestions.malojaMissing')}</Notice>
          )}

          <IgnoredList ignored={data.ignored} onRestore={(key) => void handleRestore(key)} />
        </>
      ) : !error ? (
        <EmptyState title={t('errors.generic')} />
      ) : null}
    </div>
  )
}
