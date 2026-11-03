import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MusicbrainzLinkButton } from '../components/release/MusicbrainzLinkButton'
import { ReleaseGrid, ReleaseGridSkeleton } from '../components/release/ReleaseGrid'
import { Artwork } from '../components/ui/Artwork'
import { BrandIcon } from '../components/ui/BrandIcon'
import { EmptyState } from '../components/ui/EmptyState'
import { FollowButton } from '../components/ui/FollowButton'
import { Notice } from '../components/ui/Notice'
import { IconArrowLeft, IconExternal, IconMusic, IconRefresh } from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import { useArtistDetail } from '../hooks/useArtistDetail'
import { useMusicbrainzStatus } from '../hooks/useMusicbrainzStatus'
import type { Release } from '../types'
import { buildMusicbrainzArtistSearchLink } from '../utils/musicbrainzSearchLink'
import { buildMusicbrainzArtistViewLink } from '../utils/musicbrainzViewLink'

function ReleaseSection({ title, releases }: { title: string; releases: Release[] }) {
  if (!releases.length) {
    return null
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3 border-b border-line pb-3">
        <h2 className="font-display text-xl font-semibold text-fg">{title}</h2>
        <span className="chip chip-neutral">{releases.length}</span>
      </div>
      <ReleaseGrid releases={releases} />
    </section>
  )
}

export function ArtistDetail() {
  const { id } = useParams<{ id: string }>()
  const { t } = useLanguage()
  const {
    artist,
    provider,
    releases,
    groupedReleases,
    isFollowing,
    isLoading,
    isFollowActionLoading,
    error,
    refresh,
    toggleFollow,
  } = useArtistDetail(id)
  const { status: artistMusicbrainzStatus } = useMusicbrainzStatus(artist?.externalUrl, 'artist', Boolean(artist))
  const [showSyncNotice, setShowSyncNotice] = useState(false)
  const noticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current) {
        clearTimeout(noticeTimeoutRef.current)
      }
    }
  }, [])

  const handleFollowToggle = async () => {
    const wasFollowing = isFollowing
    await toggleFollow()

    if (wasFollowing) {
      setShowSyncNotice(false)
      return
    }

    setShowSyncNotice(true)

    if (noticeTimeoutRef.current) {
      clearTimeout(noticeTimeoutRef.current)
    }

    noticeTimeoutRef.current = setTimeout(() => {
      setShowSyncNotice(false)
    }, 12000)
  }

  if (!id) {
    return <EmptyState title={t('artistDetail.notFound')} />
  }

  const displayName = artist?.name ?? t('artistDetail.title')

  return (
    <section className="space-y-8">
      <div className="space-y-4">
        <Link
          to="/artists"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition hover:text-fg"
        >
          <IconArrowLeft className="h-4 w-4" />
          {t('artistDetail.back')}
        </Link>

        <div className="card relative overflow-hidden p-5 sm:p-6">
          {artist?.imageUrl ? (
            <img
              src={artist.imageUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-15 blur-3xl"
            />
          ) : null}

          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
            <Artwork
              src={artist?.imageUrl}
              alt={displayName}
              fallback={
                <span className="font-display text-3xl font-bold">{(artist?.name ?? id).slice(0, 2).toUpperCase()}</span>
              }
              className="h-28 w-28 shrink-0 rounded-2xl shadow-lg sm:h-32 sm:w-32"
            />

            <div className="min-w-0 flex-1">
              <h1 className="font-display text-3xl font-bold tracking-tight break-words text-fg sm:text-4xl">
                {displayName}
              </h1>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="chip chip-neutral">
                  <BrandIcon brand={provider} className="h-3 w-3" />
                  {t(`provider.${provider}`)}
                </span>
                {releases.length ? (
                  <span className="chip chip-neutral">
                    {releases.length} {t('artistDetail.releases')}
                  </span>
                ) : null}
                {artist?.genres.map((genre) => (
                  <span key={genre} className="chip bg-accent-soft text-accent-fg">
                    {genre}
                  </span>
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <FollowButton
                  isFollowing={isFollowing}
                  isLoading={isFollowActionLoading}
                  onClick={() => void handleFollowToggle()}
                />
                {artist?.externalUrl ? (
                  <a href={artist.externalUrl} target="_blank" rel="noreferrer" className="btn btn-outline">
                    <IconExternal />
                    {t('artistDetail.openExternal')}
                  </a>
                ) : null}
                {artist && artistMusicbrainzStatus?.found === false ? (
                  <MusicbrainzLinkButton
                    href={buildMusicbrainzArtistSearchLink(artist.name)}
                    tooltip={t('musicbrainz.missingArtistTooltip')}
                    found={false}
                    size="pill"
                  />
                ) : null}
                {artist && artistMusicbrainzStatus?.found === true && artistMusicbrainzStatus.mbid ? (
                  <MusicbrainzLinkButton
                    href={buildMusicbrainzArtistViewLink(artistMusicbrainzStatus.mbid)}
                    tooltip={t('musicbrainz.foundArtistTooltip')}
                    found
                    size="pill"
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={isLoading}
                  className="btn btn-outline"
                >
                  <IconRefresh className={isLoading ? 'animate-spin' : ''} />
                  {t('artistDetail.refresh')}
                </button>
              </div>
            </div>
          </div>
        </div>

        {showSyncNotice ? <Notice>{t('actions.syncInBackground')}</Notice> : null}
        {error ? <Notice tone="error">{error || t('errors.generic')}</Notice> : null}
      </div>

      {isLoading && !releases.length ? (
        <div role="status" aria-label={t('artistDetail.loading')}>
          <ReleaseGridSkeleton />
        </div>
      ) : null}

      {!isLoading && !error && !releases.length ? (
        <EmptyState title={t('artistDetail.noReleases')} icon={<IconMusic className="h-6 w-6" />} />
      ) : null}

      <ReleaseSection title={t('artistDetail.albums')} releases={groupedReleases.albums} />
      <ReleaseSection title={t('artistDetail.singles')} releases={groupedReleases.singles} />
      <ReleaseSection title={t('artistDetail.compilations')} releases={groupedReleases.compilations} />
    </section>
  )
}
