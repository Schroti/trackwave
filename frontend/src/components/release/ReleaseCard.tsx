import { useLanguage } from '../../contexts/LanguageContext'
import { useSeenReleasesStore } from '../../store/useSeenReleasesStore'
import { useWantedReleasesStore } from '../../store/useWantedReleasesStore'
import type { Release } from '../../types'
import { ReleaseMusicbrainzActions } from './ReleaseMusicbrainzActions'
import { ReleaseTypeTag } from './ReleaseTypeTag'

interface ReleaseCardProps {
  release: Release
  checkMusicbrainz?: boolean
}

function buildSearchLink(provider: 'spotify' | 'deezer', release: Release): string {
  const query = encodeURIComponent(`${release.title} ${release.artistName}`)

  if (provider === 'spotify') {
    return `https://open.spotify.com/search/${query}`
  }

  return `https://www.deezer.com/search/${query}`
}

function normalizeReleaseDate(value: string, precision: Release['releaseDatePrecision']): string {
  if (precision === 'year') {
    return `${value}-01-01`
  }

  if (precision === 'month') {
    return `${value}-01`
  }

  return value
}

export function ReleaseCard({ release, checkMusicbrainz = false }: ReleaseCardProps) {
  const { t } = useLanguage()
  const date = new Date(normalizeReleaseDate(release.releaseDate, release.releaseDatePrecision))
  const deezerUrl = release.provider === 'deezer' ? release.externalUrl : buildSearchLink('deezer', release)
  const spotifyUrl = release.provider === 'spotify' ? release.externalUrl : buildSearchLink('spotify', release)
  const hasCover = Boolean(release.coverUrl)
  const isSeen = useSeenReleasesStore((state) => state.isSeen(release.provider, release.id))
  const toggleSeen = useSeenReleasesStore((state) => state.toggleSeen)
  const isWanted = useWantedReleasesStore((state) => state.isWanted(release))
  const toggleWanted = useWantedReleasesStore((state) => state.toggleWanted)

  return (
    <article className={`glass-panel rounded-2xl p-4 transition-opacity ${isSeen ? 'opacity-60' : ''}`}>
      {hasCover ? (
        <img
          src={release.coverUrl}
          alt={release.title}
          className="h-48 w-full rounded-xl object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex h-48 w-full items-center justify-center rounded-xl bg-slate-200 text-sm font-semibold text-slate-600">
          {release.title}
        </div>
      )}
      <div className="mt-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="truncate text-lg font-semibold text-slate-900">{release.title}</h3>
          <ReleaseTypeTag type={release.type} />
        </div>
        <p className="mt-1 text-sm text-slate-600">{release.artistName}</p>
        <p className="mt-1 text-sm text-slate-600">{date.toLocaleDateString()}</p>
        <p className="mt-1 text-xs text-slate-500">
          {release.totalTracks} {t('release.tracks')}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href={spotifyUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={t('release.openSpotify')}
            title={t('release.openSpotify')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-500"
          >
            <img src="/icons/spotify.svg" alt="" aria-hidden="true" className="h-5 w-5" />
          </a>
          <a
            href={deezerUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={t('release.openDeezer')}
            title={t('release.openDeezer')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-700 text-white hover:bg-cyan-600"
          >
            <img src="/icons/deezer.svg" alt="" aria-hidden="true" className="h-5 w-5" />
          </a>
          <ReleaseMusicbrainzActions release={release} enabled={checkMusicbrainz} />
          <button
            type="button"
            onClick={() => void toggleWanted(release)}
            aria-pressed={isWanted}
            aria-label={isWanted ? t('release.unmarkWanted') : t('release.markWanted')}
            title={isWanted ? t('release.unmarkWanted') : t('release.markWanted')}
            className={`ml-auto inline-flex h-9 w-9 items-center justify-center rounded-lg ${
              isWanted
                ? 'bg-cyan-700 text-white hover:bg-cyan-600'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark-border-primary'
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
              <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => void toggleSeen(release.provider, release.id)}
            aria-pressed={isSeen}
            aria-label={isSeen ? t('release.markUnseen') : t('release.markSeen')}
            title={isSeen ? t('release.markUnseen') : t('release.markSeen')}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
              isSeen
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark-border-primary'
            }`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
              <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </article>
  )
}
