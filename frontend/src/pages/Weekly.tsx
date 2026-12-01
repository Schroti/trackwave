import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from '../components/ui/EmptyState'
import { Artwork } from '../components/ui/Artwork'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import {
  IconBan,
  IconCheck,
  IconDownload,
  IconExternal,
  IconMusic,
  IconPause,
  IconPlay,
  IconRefresh,
  IconSparkles,
} from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import {
  banWeeklyArtist,
  fetchWeekly,
  generateWeekly,
  unbanWeeklyArtist,
  weeklyPreviewUrl,
  type WeeklyResponse,
  type WeeklyTrack,
} from '../services/api'
import { useWantedReleasesStore } from '../store/useWantedReleasesStore'

const POLL_INTERVAL_MS = 3_000

function fill(text: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((result, [key, value]) => result.replace(`{${key}}`, String(value)), text)
}

interface TrackRowProps {
  track: WeeklyTrack
  isPlaying: boolean
  isBanned: boolean
  onTogglePlay: () => void
  onBan: () => void
  onUnban: () => void
}

function TrackRow({ track, isPlaying, isBanned, onTogglePlay, onBan, onUnban }: TrackRowProps) {
  const { t, language } = useLanguage()
  const isWanted = useWantedReleasesStore((state) => (track.release ? state.isWanted(track.release) : false))
  const toggleWanted = useWantedReleasesStore((state) => state.toggleWanted)
  const otherArtists = track.artistNames.filter((name) => name !== track.artistName)
  const because = track.because.join(', ')

  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-3 ${isBanned ? 'opacity-50' : ''}`}>
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={isPlaying ? t('weekly.pause') : t('weekly.play')}
        title={isPlaying ? t('weekly.pause') : t('weekly.play')}
        className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg"
      >
        <Artwork src={track.coverUrl} alt="" fallback={<IconMusic className="h-5 w-5 opacity-60" />} className="h-14 w-14" />
        <span
          className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition ${
            isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
          }`}
        >
          {isPlaying ? <IconPause className="h-5 w-5" /> : <IconPlay className="h-5 w-5" />}
        </span>
      </button>

      <div className="min-w-0 flex-1 basis-56">
        <div className="flex items-center gap-2">
          <h3 className="truncate font-display font-semibold text-fg" title={track.title}>
            {track.title}
          </h3>
          <span
            className={`chip shrink-0 ${
              track.kind === 'new'
                ? 'bg-accent-soft text-accent-fg'
                : 'chip-neutral'
            }`}
          >
            {track.kind === 'new' ? t('weekly.kindNew') : t('weekly.kindKnown')}
          </span>
        </div>
        <p className="mt-0.5 truncate text-sm text-muted">
          <Link to={`/artist/${track.artistId}`} className="font-semibold transition hover:text-accent-fg">
            {track.artistName}
          </Link>
          {otherArtists.length ? `, ${otherArtists.join(', ')}` : ''}
          {track.fans !== null
            ? ` · ${fill(t('weekly.fans'), { count: new Intl.NumberFormat(language).format(track.fans) })}`
            : ''}
        </p>
        {isBanned ? (
          <p className="mt-0.5 text-xs text-subtle">
            {t('weekly.banned')} ·{' '}
            <button type="button" onClick={onUnban} className="font-semibold text-accent-fg hover:underline">
              {t('weekly.undoBan')}
            </button>
          </p>
        ) : because ? (
          <p className="mt-0.5 truncate text-xs text-subtle" title={because}>
            {fill(t(track.source === 'similarTrack' ? 'weekly.becauseSimilarTrack' : 'weekly.becauseArtist'), {
              names: because,
            })}
          </p>
        ) : null}
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <a
          href={`https://www.deezer.com/track/${track.trackId}`}
          target="_blank"
          rel="noreferrer"
          aria-label={t('release.openDeezer')}
          title={t('release.openDeezer')}
          className="icon-btn icon-btn-deezer"
        >
          <img src="/icons/deezer.svg" alt="" aria-hidden="true" />
        </a>
        {!isBanned ? (
          <button
            type="button"
            onClick={onBan}
            aria-label={t('weekly.ban')}
            title={t('weekly.ban')}
            className="icon-btn"
          >
            <IconBan className="h-4 w-4" />
          </button>
        ) : null}
        {track.release ? (
          <button
            type="button"
            onClick={() => void toggleWanted(track.release!, { download: true })}
            aria-pressed={isWanted}
            title={isWanted ? t('downloads.remove') : track.release.title}
            className={`btn btn-sm ${isWanted ? 'btn-outline' : 'btn-primary'}`}
          >
            {isWanted ? <IconCheck /> : <IconDownload />}
            <span className="hidden sm:inline">{isWanted ? t('weekly.releaseAdded') : t('weekly.addRelease')}</span>
          </button>
        ) : null}
      </div>
    </li>
  )
}

export function Weekly() {
  const { t, language } = useLanguage()
  const [data, setData] = useState<WeeklyResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const tracks = useMemo(() => data?.playlist?.tracks ?? [], [data])
  const running = Boolean(data?.status.running)

  const load = useCallback(async () => {
    try {
      setData(await fetchWeekly())
      setError(null)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t('errors.generic'))
    }
  }, [t])

  useEffect(() => {
    let active = true

    fetchWeekly()
      .then((response) => {
        if (active) {
          setData(response)
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : t('errors.generic'))
        }
      })

    return () => {
      active = false
    }
  }, [t])

  useEffect(() => {
    if (!running) {
      return
    }

    const handle = setInterval(() => void load(), POLL_INTERVAL_MS)
    return () => clearInterval(handle)
  }, [running, load])

  const play = (trackId: string | null) => {
    const audio = audioRef.current
    setPreviewError(null)

    if (!audio) {
      return
    }

    if (!trackId) {
      audio.pause()
      setPlayingId(null)
      return
    }

    audio.src = weeklyPreviewUrl(trackId)
    setPlayingId(trackId)
    audio.play().catch(() => {
      setPlayingId(null)
      setPreviewError(t('weekly.noPreview'))
    })
  }

  // Plays through the list like the playlist itself would.
  const handleEnded = () => {
    const index = tracks.findIndex((track) => track.trackId === playingId)
    play(tracks[index + 1]?.trackId ?? null)
  }

  const handleGenerate = async () => {
    try {
      setData(await generateWeekly())
      setError(null)
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : t('errors.generic'))
    }
  }

  const handleBan = async (track: WeeklyTrack) => {
    try {
      setData(await banWeeklyArtist(track.artistId, track.artistName))
    } catch (banError) {
      setError(banError instanceof Error ? banError.message : t('errors.generic'))
    }
  }

  const handleUnban = async (artistId: string) => {
    try {
      setData(await unbanWeeklyArtist(artistId))
    } catch (banError) {
      setError(banError instanceof Error ? banError.message : t('errors.generic'))
    }
  }

  if (!data) {
    return error ? (
      <Notice tone="error">{error}</Notice>
    ) : (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    )
  }

  const { playlist, status, bans } = data
  const bannedIds = new Set(bans.map((ban) => ban.artistId))
  const stats = status.lastStats

  return (
    <section className="space-y-6">
      <audio ref={audioRef} onEnded={handleEnded} preload="none" className="hidden" />
      <PageHeader
        title={t('weekly.title')}
        subtitle={t('weekly.subtitle')}
        actions={
          <>
            {playlist?.deezerUrl ? (
              <a href={playlist.deezerUrl} target="_blank" rel="noreferrer" className="btn btn-outline">
                <IconExternal />
                {t('weekly.openDeezer')}
              </a>
            ) : null}
            {status.historyAvailable ? (
              <button type="button" onClick={() => void handleGenerate()} disabled={running} className="btn btn-primary">
                {running ? <Spinner className="h-3.5 w-3.5" /> : <IconRefresh />}
                {running ? t('weekly.generating') : t('weekly.generate')}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Notice tone="error">{error}</Notice> : null}
      {status.lastError ? <Notice tone="error">{status.lastError}</Notice> : null}
      {running ? <Notice>{t('weekly.generating')}</Notice> : null}
      {playlist?.deezerError ? (
        <Notice tone="error">
          {t('weekly.deezerError')} {playlist.deezerError}
        </Notice>
      ) : null}
      {stats?.warnings.length ? (
        <Notice tone="error">
          {t('weekly.warnings')} {stats.warnings.join('; ')}
        </Notice>
      ) : null}
      {previewError ? <Notice tone="error">{previewError}</Notice> : null}

      {!playlist ? (
        status.historyAvailable ? (
          <EmptyState
            icon={<IconSparkles className="h-6 w-6" />}
            title={t('weekly.empty')}
            description={t('weekly.emptyHint')}
          />
        ) : (
          <EmptyState
            icon={<IconSparkles className="h-6 w-6" />}
            title={t('weekly.notConfigured')}
            description={t('weekly.notConfiguredHint')}
            action={
              <Link to="/settings" className="btn btn-primary">
                {t('weekly.openSettings')}
              </Link>
            }
          />
        )
      ) : (
        <div className="card p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-3">
            <h2 className="font-display text-lg font-semibold text-fg">
              {fill(t('weekly.week'), { week: playlist.weekKey.split('-W')[1] ?? playlist.weekKey })}
            </h2>
            <p className="text-xs text-subtle">
              {fill(t('weekly.madeAt'), {
                date: new Date(playlist.createdAt).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' }),
              })}
              {stats ? ` · ${fill(t('weekly.stats'), { seeds: stats.seeds, heard: stats.heardSongs })}` : ''}
            </p>
          </div>
          <ul className="divide-y divide-line">
            {tracks.map((track) => (
              <TrackRow
                key={track.trackId}
                track={track}
                isPlaying={playingId === track.trackId}
                isBanned={bannedIds.has(track.artistId)}
                onTogglePlay={() => play(playingId === track.trackId ? null : track.trackId)}
                onBan={() => void handleBan(track)}
                onUnban={() => void handleUnban(track.artistId)}
              />
            ))}
          </ul>
        </div>
      )}

      {bans.length ? (
        <details className="card p-4 sm:p-5">
          <summary className="cursor-pointer font-display font-semibold text-fg">
            {t('weekly.bansTitle')} ({bans.length})
          </summary>
          <ul className="mt-3 flex flex-wrap gap-2">
            {bans.map((ban) => (
              <li key={ban.artistId} className="chip chip-neutral">
                {ban.artistName}
                <button
                  type="button"
                  onClick={() => void handleUnban(ban.artistId)}
                  className="font-semibold text-accent-fg hover:underline"
                >
                  {t('weekly.undoBan')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}
