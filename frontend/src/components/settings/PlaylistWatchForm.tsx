import { useEffect, useState, type FormEvent } from 'react'
import { useLanguage } from '../../contexts/LanguageContext'
import {
  checkPlaylistWatch,
  fetchDeezerPlaylists,
  fetchPlaylistWatch,
  savePlaylistWatch,
  saveRemoveAfterDownload,
  type DeezerPlaylistOption,
  type PlaylistWatchStatus,
} from '../../services/api'
import { useWantedReleasesStore } from '../../store/useWantedReleasesStore'
import { Notice } from '../ui/Notice'
import { Spinner } from '../ui/Spinner'
import { IconRefresh } from '../ui/icons'

function formatTime(value: string, language: string): string {
  return new Date(value).toLocaleString(language, { dateStyle: 'short', timeStyle: 'short' })
}

// Picks the Deezer playlist whose new songs Trackwave downloads on its own.
export function PlaylistWatchForm() {
  const { t, language } = useLanguage()
  const refreshWantedReleases = useWantedReleasesStore((state) => state.refresh)
  const [status, setStatus] = useState<PlaylistWatchStatus | null>(null)
  const [playlists, setPlaylists] = useState<DeezerPlaylistOption[] | null>(null)
  const [playlistError, setPlaylistError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [includeExisting, setIncludeExisting] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isChecking, setIsChecking] = useState(false)
  const [isTogglingRemoval, setIsTogglingRemoval] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    let active = true

    fetchPlaylistWatch()
      .then((loaded) => {
        if (active) {
          setStatus(loaded)
          setSelectedId(loaded.playlist?.id ?? '')
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
        }
      })

    fetchDeezerPlaylists()
      .then((loaded) => {
        if (active) {
          setPlaylists(loaded)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setPlaylistError(error instanceof Error ? error.message : t('errors.generic'))
        }
      })

    return () => {
      active = false
    }
  }, [t])

  const currentId = status?.playlist?.id ?? ''
  const isChanged = selectedId !== currentId

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setIsSaving(true)
    setResult(null)

    try {
      const saved = await savePlaylistWatch(selectedId || null, includeExisting)
      setStatus(saved)
      setIncludeExisting(false)
      setResult({ ok: true, message: t('settings.saved') })
      void refreshWantedReleases()
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsSaving(false)
    }
  }

  const handleCheck = async () => {
    setIsChecking(true)
    setResult(null)

    try {
      setStatus(await checkPlaylistWatch())
      void refreshWantedReleases()
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsChecking(false)
    }
  }

  const handleRemoveToggle = async (enabled: boolean) => {
    setIsTogglingRemoval(true)
    setResult(null)

    try {
      setStatus(await saveRemoveAfterDownload(enabled))
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsTogglingRemoval(false)
    }
  }

  if (!status) {
    return result ? (
      <Notice tone="error">{result.message}</Notice>
    ) : (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
      </div>
    )
  }

  // Keeps the watched playlist selectable even while the list of playlists can't be loaded.
  const options =
    status.playlist && !playlists?.some((playlist) => playlist.id === status.playlist?.id)
      ? [{ id: status.playlist.id, title: status.playlist.title, trackCount: null }, ...(playlists ?? [])]
      : (playlists ?? [])

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      {status.playlist ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            {t('settings.discoveryWatching')}: {status.playlist.title}
          </span>
          <span className="text-xs text-subtle">
            {t('settings.discoveryEvery').replace('{minutes}', String(status.intervalMinutes))} ·{' '}
            {status.lastCheckAt
              ? `${t('settings.discoveryLastCheck')} ${formatTime(status.lastCheckAt, language)}`
              : t('settings.discoveryNeverChecked')}
          </span>
          <button
            type="button"
            onClick={() => void handleCheck()}
            disabled={isChecking || status.running}
            className="btn btn-sm btn-outline"
          >
            <IconRefresh className={isChecking || status.running ? 'animate-spin' : ''} />
            {t('settings.discoveryCheckNow')}
          </button>
        </div>
      ) : null}

      {status.lastError ? <Notice tone="error">{status.lastError}</Notice> : null}

      {status.playlist ? (
        <label className="flex items-start gap-2.5 text-sm text-fg">
          <input
            type="checkbox"
            checked={status.removeAfterDownload}
            onChange={(event) => void handleRemoveToggle(event.target.checked)}
            disabled={isTogglingRemoval || (!status.removalAvailable && !status.removeAfterDownload)}
            className="mt-0.5 h-4 w-4 accent-accent"
          />
          <span>
            {t('settings.discoveryRemoveAfterDownload')}
            <span className="block text-xs text-subtle">
              {status.removalAvailable
                ? t('settings.discoveryRemoveAfterDownloadHint')
                : t('settings.discoveryRemoveNeedsArl')}
              {status.removedCount
                ? ` ${t('settings.discoveryRemovedCount').replace('{count}', String(status.removedCount))}`
                : ''}
            </span>
          </span>
        </label>
      ) : null}

      {status.removalError ? <Notice tone="error">{status.removalError}</Notice> : null}

      <label className="block space-y-2">
        <span className="text-sm font-semibold text-fg">{t('settings.discoveryPlaylist')}</span>
        <select
          value={selectedId}
          onChange={(event) => setSelectedId(event.target.value)}
          disabled={!playlists && !status.playlist}
          className="field h-10 px-3 text-sm"
        >
          <option value="">{t('settings.discoveryNone')}</option>
          {options.map((playlist) => (
            <option key={playlist.id} value={playlist.id}>
              {playlist.title}
              {playlist.trackCount !== null ? ` · ${playlist.trackCount} ${t('release.tracks')}` : ''}
            </option>
          ))}
        </select>
        <span className="block text-xs text-subtle">
          {playlistError ? `${t('settings.discoveryNoPlaylists')} ${playlistError}` : t('settings.discoveryPlaylistHint')}
        </span>
      </label>

      {selectedId && selectedId !== currentId ? (
        <label className="flex items-start gap-2.5 text-sm text-fg">
          <input
            type="checkbox"
            checked={includeExisting}
            onChange={(event) => setIncludeExisting(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-accent"
          />
          <span>
            {t('settings.discoveryIncludeExisting')}
            <span className="block text-xs text-subtle">{t('settings.discoveryIncludeExistingHint')}</span>
          </span>
        </label>
      ) : null}

      {status.recentlyAdded.length ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-fg">{t('settings.discoveryRecentlyAdded')}</p>
          <ul className="space-y-1 text-sm text-muted">
            {status.recentlyAdded.map((entry) => (
              <li key={`${entry.releaseId}-${entry.addedAt}`} className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold text-fg">{entry.title}</span>
                <span>· {entry.artistName}</span>
                <span className="text-xs text-subtle">{formatTime(entry.addedAt, language)}</span>
                {entry.error ? (
                  <span className="chip bg-red-500/15 text-red-700 dark:text-red-300" title={entry.error}>
                    {t('downloads.statusError')}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <button type="submit" disabled={isSaving || !isChanged} className="btn btn-primary">
          {isSaving ? <Spinner className="h-3.5 w-3.5" /> : null}
          {isSaving ? t('settings.saving') : t('settings.save')}
        </button>
      </div>
    </form>
  )
}
