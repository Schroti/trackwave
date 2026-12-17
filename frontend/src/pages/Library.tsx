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
  removeDuplicateSingle,
  type DuplicateSingle,
  type LibraryCleanup,
  type MalojaFix,
} from '../services/api'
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

  const applyFixes = async (busyKey: string, keys?: string[]) => {
    setBusy(busyKey)
    setResult(null)

    try {
      const response = await applyMalojaFixes(keys)
      setData(response.analysis)
      setResult(
        response.errors.length
          ? { ok: false, message: response.errors.join(' · ') }
          : { ok: true, message: fill(t('library.fixesApplied'), { count: response.applied }) },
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

  const fixable = data?.malojaFixes.filter((fix) => fix.mode) ?? []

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
                    <Link to="/settings" className="underline">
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
