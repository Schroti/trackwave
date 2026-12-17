import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from '../components/ui/EmptyState'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import { IconCheck, IconLibrary, IconRefresh, IconSettings, IconSync, IconX } from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import { fill } from '../i18n/fill'
import {
  applyMalojaFixes,
  fetchLibraryCleanup,
  mergeMalojaAlbums,
  removeDuplicateSingle,
  type CleanupApplyResult,
  type DuplicateSingle,
  type LibraryCleanup,
  type MalojaAlbumMerge,
  type MalojaFix,
} from '../services/api'

// Long lists (hundreds of split albums) show this many rows until expanded.
const COLLAPSED_ROWS = 25
import { useLibraryStore } from '../store/useLibraryStore'

interface SectionProps {
  title: string
  hint: string
  count: number
  actions?: ReactNode
  children: ReactNode
}

function Section({ title, hint, count, actions, children }: SectionProps) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-fg">
            {title}
            <span className="font-sans text-sm font-semibold text-subtle">{count}</span>
          </h2>
          <p className="text-sm text-muted">{hint}</p>
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}

function MalojaFixRow({ fix, canEdit, busy, onApply }: { fix: MalojaFix; canEdit: boolean; busy: boolean; onApply: () => void }) {
  const { t } = useLanguage()
  const scrobbles = fix.tracks.reduce((sum, track) => sum + track.scrobbles, 0)

  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">
          <span className="text-muted">{fix.fromAlbum}</span>
          <span className="mx-1.5 text-subtle">→</span>
          {fix.toAlbum}
        </p>
        <p className="truncate text-xs text-subtle">
          {fix.artist} · {fix.tracks.map((track) => track.title).join(', ')} ·{' '}
          {fill(t('library.scrobbles'), { count: scrobbles })}
        </p>
      </div>
      {fix.mode ? (
        <button
          type="button"
          onClick={onApply}
          disabled={!canEdit || busy}
          className="btn btn-sm btn-outline"
          title={fix.mode === 'rename' ? t('library.renameHint') : t('library.moveHint')}
        >
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <IconSync />}
          {t('library.applyFix')}
        </button>
      ) : (
        <span className="chip chip-neutral" title={t('library.albumMissingHint')}>
          {t('library.albumMissing')}
        </span>
      )}
    </li>
  )
}

function AlbumMergeRow({
  merge,
  canEdit,
  busy,
  onMerge,
}: {
  merge: MalojaAlbumMerge
  canEdit: boolean
  busy: boolean
  onMerge: () => void
}) {
  const { t } = useLanguage()
  const describe = (entry: { artists: string[]; scrobbles: number }) =>
    `${entry.artists.join(', ')} (${fill(t('library.scrobbles'), { count: entry.scrobbles })})`

  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
          <span className="truncate">{merge.title}</span>
          {merge.inLibrary ? (
            <span className="chip shrink-0 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              {t('library.inNavidrome')}
            </span>
          ) : null}
        </p>
        <p className="truncate text-xs text-subtle" title={merge.sources.map(describe).join(' · ')}>
          {describe(merge.target)}
          <span className="mx-1.5">←</span>
          {merge.sources.map(describe).join(' · ')}
        </p>
      </div>
      <button type="button" onClick={onMerge} disabled={!canEdit || busy} className="btn btn-sm btn-outline">
        {busy ? <Spinner className="h-3.5 w-3.5" /> : <IconSync />}
        {t('library.mergeAlbums')}
      </button>
    </li>
  )
}

function DuplicateRow({
  duplicate,
  canRemove,
  busy,
  onRemove,
}: {
  duplicate: DuplicateSingle
  canRemove: boolean
  busy: boolean
  onRemove: () => void
}) {
  const { t } = useLanguage()
  const removable = canRemove && Boolean(duplicate.single.mbid)

  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">
          {duplicate.single.name}
          <span className="mx-1.5 font-normal text-subtle">{t('library.alsoOn')}</span>
          <span className="text-muted">{duplicate.album.name}</span>
        </p>
        <p className="truncate text-xs text-subtle">{duplicate.single.artist}</p>
        {duplicate.otherTracks.length ? (
          <p className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
            {fill(t('library.otherTracks'), { tracks: duplicate.otherTracks.join(', ') })}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={!removable || busy}
        className="btn btn-sm btn-outline"
        title={
          !canRemove ? t('library.removeNeedsBeets') : !duplicate.single.mbid ? t('library.removeNeedsMbid') : undefined
        }
      >
        {busy ? <Spinner className="h-3.5 w-3.5" /> : <IconX />}
        {t('library.removeSingle')}
      </button>
    </li>
  )
}

export function Library() {
  const { t } = useLanguage()
  const hydrateLibrary = useLibraryStore((state) => state.hydrate)
  const [data, setData] = useState<LibraryCleanup | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  // Key of what is being worked on: a fix key, 'all', or 'single:<id>'.
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [showAllMerges, setShowAllMerges] = useState(false)

  const showError = useCallback(
    (error: unknown) => setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') }),
    [t],
  )

  // The first check runs when the page opens; Maloja's full chart takes a few seconds.
  useEffect(() => {
    let active = true

    fetchLibraryCleanup()
      .then((response) => active && setData(response))
      .catch((error: unknown) => active && showError(error))
      .finally(() => active && setIsLoading(false))

    return () => {
      active = false
    }
  }, [showError])

  const reload = async () => {
    setIsLoading(true)
    setResult(null)

    try {
      setData(await fetchLibraryCleanup(true))
    } catch (error) {
      showError(error)
    } finally {
      setIsLoading(false)
    }
  }

  const runMaloja = async (busyKey: string, action: () => Promise<CleanupApplyResult>, doneText: string) => {
    setBusy(busyKey)
    setResult(null)

    try {
      const response = await action()
      setData(response.analysis)
      setResult(
        response.errors.length
          ? { ok: false, message: response.errors.join(' · ') }
          : { ok: true, message: fill(doneText, { count: response.applied }) },
      )
    } catch (error) {
      showError(error)
    } finally {
      setBusy(null)
    }
  }

  const removeSingle = async (duplicate: DuplicateSingle) => {
    const warning = duplicate.otherTracks.length
      ? `\n\n${fill(t('library.otherTracks'), { tracks: duplicate.otherTracks.join(', ') })}`
      : ''

    if (!window.confirm(`${fill(t('library.removeConfirm'), { single: duplicate.single.name, album: duplicate.album.name })}${warning}`)) {
      return
    }

    setBusy(`single:${duplicate.single.id}`)
    setResult(null)

    try {
      setData(await removeDuplicateSingle(duplicate.single.id))
      setResult({ ok: true, message: fill(t('library.singleRemoved'), { single: duplicate.single.name }) })
      void hydrateLibrary()
    } catch (error) {
      showError(error)
    } finally {
      setBusy(null)
    }
  }

  const applyFixes = (busyKey: string, keys?: string[]) =>
    runMaloja(busyKey, () => applyMalojaFixes(keys), t('library.fixesApplied'))
  const mergeAlbums = (busyKey: string, keys?: string[]) =>
    runMaloja(busyKey, () => mergeMalojaAlbums(keys), t('library.albumsMerged'))

  const fixable = data?.malojaFixes.filter((fix) => fix.mode) ?? []
  const albumMerges = data?.malojaAlbumMerges ?? []
  const visibleMerges = showAllMerges ? albumMerges : albumMerges.slice(0, COLLAPSED_ROWS)

  return (
    <section className="space-y-8">
      <PageHeader
        title={t('library.title')}
        subtitle={t('library.subtitle')}
        actions={
          <button type="button" onClick={() => void reload()} disabled={isLoading} className="btn btn-outline">
            <IconRefresh className={isLoading ? 'animate-spin' : ''} />
            {t('library.refresh')}
          </button>
        }
      />

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      {!data ? (
        isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Spinner />
            {t('library.loading')}
          </div>
        ) : null
      ) : !data.navidromeConfigured ? (
        <EmptyState
          title={t('library.navidromeMissing')}
          icon={<IconLibrary className="h-6 w-6" />}
          action={
            <Link to="/settings" className="btn btn-outline">
              <IconSettings />
              {t('downloads.openSettings')}
            </Link>
          }
        />
      ) : (
        <>
          <Section
            title={t('library.malojaTitle')}
            hint={t('library.malojaHint')}
            count={data.malojaFixes.length}
            actions={
              fixable.length > 1 ? (
                <button
                  type="button"
                  onClick={() => void applyFixes('all')}
                  disabled={!data.malojaEditable || busy !== null}
                  className="btn btn-sm btn-primary"
                >
                  {busy === 'all' ? <Spinner className="h-3.5 w-3.5" /> : <IconSync />}
                  {fill(t('library.applyAll'), { count: fixable.length })}
                </button>
              ) : null
            }
          >
            {!data.malojaConfigured ? (
              <p className="text-sm text-subtle">{t('library.malojaMissing')}</p>
            ) : data.malojaError ? (
              <Notice tone="error">{data.malojaError}</Notice>
            ) : (
              <>
                {!data.malojaEditable && data.malojaFixes.length ? (
                  <Notice tone="info">
                    {t('library.malojaPasswordMissing')}{' '}
                    <Link to="/settings#service-maloja" className="underline">
                      {t('downloads.openSettings')}
                    </Link>
                  </Notice>
                ) : null}
                {data.malojaFixes.length ? (
                  <ul className="card divide-y divide-line px-4">
                    {data.malojaFixes.map((fix) => (
                      <MalojaFixRow
                        key={fix.key}
                        fix={fix}
                        canEdit={data.malojaEditable && busy === null}
                        busy={busy === fix.key}
                        onApply={() => void applyFixes(fix.key, [fix.key])}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-subtle">
                    <IconCheck className="h-4 w-4 text-emerald-600" />
                    {t('library.malojaClean')}
                  </p>
                )}
              </>
            )}
          </Section>

          {data.malojaConfigured && !data.malojaError ? (
            <Section
              title={t('library.albumMergesTitle')}
              hint={t('library.albumMergesHint')}
              count={albumMerges.length}
              actions={
                albumMerges.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(fill(t('library.mergeAllConfirm'), { count: albumMerges.length }))) {
                        void mergeAlbums('albums:all')
                      }
                    }}
                    disabled={!data.malojaEditable || busy !== null}
                    className="btn btn-sm btn-primary"
                  >
                    {busy === 'albums:all' ? <Spinner className="h-3.5 w-3.5" /> : <IconSync />}
                    {fill(t('library.mergeAll'), { count: albumMerges.length })}
                  </button>
                ) : null
              }
            >
              {albumMerges.length ? (
                <>
                  <ul className="card divide-y divide-line px-4">
                    {visibleMerges.map((merge) => (
                      <AlbumMergeRow
                        key={merge.key}
                        merge={merge}
                        canEdit={data.malojaEditable && busy === null}
                        busy={busy === merge.key}
                        onMerge={() => void mergeAlbums(merge.key, [merge.key])}
                      />
                    ))}
                  </ul>
                  {albumMerges.length > COLLAPSED_ROWS ? (
                    <button
                      type="button"
                      onClick={() => setShowAllMerges((current) => !current)}
                      className="btn btn-sm btn-outline"
                    >
                      {showAllMerges ? t('library.showLess') : fill(t('library.showAll'), { count: albumMerges.length })}
                    </button>
                  ) : null}
                </>
              ) : (
                <p className="flex items-center gap-2 text-sm text-subtle">
                  <IconCheck className="h-4 w-4 text-emerald-600" />
                  {t('library.albumMergesClean')}
                </p>
              )}
            </Section>
          ) : null}

          <Section title={t('library.duplicatesTitle')} hint={t('library.duplicatesHint')} count={data.duplicates.length}>
            {data.duplicates.length ? (
              <ul className="card divide-y divide-line px-4">
                {data.duplicates.map((duplicate) => (
                  <DuplicateRow
                    key={duplicate.single.id}
                    duplicate={duplicate}
                    canRemove={data.beetsConfigured && busy === null}
                    busy={busy === `single:${duplicate.single.id}`}
                    onRemove={() => void removeSingle(duplicate)}
                  />
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-sm text-subtle">
                <IconCheck className="h-4 w-4 text-emerald-600" />
                {t('library.duplicatesClean')}
              </p>
            )}
          </Section>
        </>
      )}
    </section>
  )
}
