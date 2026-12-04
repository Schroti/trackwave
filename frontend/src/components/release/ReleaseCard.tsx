import { useLanguage } from '../../contexts/LanguageContext'
import { useMusicbrainzStatus } from '../../hooks/useMusicbrainzStatus'
import { isReleaseInLibrary, useLibraryStore } from '../../store/useLibraryStore'
import { useSeenReleasesStore } from '../../store/useSeenReleasesStore'
import { useWantedReleasesStore } from '../../store/useWantedReleasesStore'
import type { Release } from '../../types'
import { getReleaseArtists } from '../../utils/releaseArtists'
import { formatReleaseDate } from '../../utils/releaseDate'
import { Artwork } from '../ui/Artwork'
import { IconCheck, IconDownload, IconLibrary, IconMusic } from '../ui/icons'
import { ReleaseArtistLinks } from './ReleaseArtistLinks'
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

export function ReleaseCard({ release, checkMusicbrainz = false }: ReleaseCardProps) {
  const { t, locale } = useLanguage()
  const deezerUrl = release.provider === 'deezer' ? release.externalUrl : buildSearchLink('deezer', release)
  const spotifyUrl = release.provider === 'spotify' ? release.externalUrl : buildSearchLink('spotify', release)
  const isSeen = useSeenReleasesStore((state) => state.isSeen(release.provider, release.id))
  const toggleSeen = useSeenReleasesStore((state) => state.toggleSeen)
  const isWanted = useWantedReleasesStore((state) => state.isWanted(release))
  const toggleWanted = useWantedReleasesStore((state) => state.toggleWanted)
  const musicbrainz = useMusicbrainzStatus(release.externalUrl, 'release', checkMusicbrainz)
  const isInLibrary = useLibraryStore((state) => isReleaseInLibrary(state, release, musicbrainz.status?.mbid))

  return (
    <article className="card flex flex-col p-3">
      <div className="relative">
        <Artwork
          src={release.coverUrl}
          alt={release.title}
          fallback={<IconMusic className="h-10 w-10 opacity-60" />}
          className={`aspect-square w-full rounded-xl transition ${isSeen ? 'opacity-45 grayscale-[60%]' : ''}`}
        />
        <div className="absolute top-2 left-2">
          <ReleaseTypeTag type={release.type} />
        </div>
        {isSeen ? (
          <span className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white shadow">
            <IconCheck className="h-3.5 w-3.5" />
          </span>
        ) : null}
        {isInLibrary ? (
          <span
            className="chip absolute bottom-2 left-2 bg-emerald-600 text-white shadow"
            title={t('release.inLibraryTooltip')}
          >
            <IconLibrary className="h-3.5 w-3.5" />
            {t('release.inLibrary')}
          </span>
        ) : null}
      </div>

      <div className={`mt-3 min-w-0 px-1 transition-opacity ${isSeen ? 'opacity-60' : ''}`}>
        <h3 className="truncate font-display text-base font-semibold text-fg" title={release.title}>
          {release.title}
        </h3>
        <p
          className="truncate text-sm font-semibold text-muted"
          title={getReleaseArtists(release)
            .map((artist) => artist.name)
            .join(', ')}
        >
          <ReleaseArtistLinks release={release} />
        </p>
        <p className="mt-1 text-xs text-subtle">
          {formatReleaseDate(release, locale)} · {release.totalTracks} {t('release.tracks')}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line px-1 pt-3">
        <a
          href={spotifyUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={t('release.openSpotify')}
          title={t('release.openSpotify')}
          className="icon-btn icon-btn-spotify"
        >
          <img src="/icons/spotify.svg" alt="" aria-hidden="true" />
        </a>
        <a
          href={deezerUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={t('release.openDeezer')}
          title={t('release.openDeezer')}
          className="icon-btn icon-btn-deezer"
        >
          <img src="/icons/deezer.svg" alt="" aria-hidden="true" />
        </a>
        <ReleaseMusicbrainzActions release={release} musicbrainz={musicbrainz} />
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void toggleWanted(release)}
            aria-pressed={isWanted}
            aria-label={isWanted ? t('release.unmarkWanted') : t('release.markWanted')}
            title={isWanted ? t('release.unmarkWanted') : t('release.markWanted')}
            className={`icon-btn ${isWanted ? 'icon-btn-active' : ''}`}
          >
            <IconDownload />
          </button>
          <button
            type="button"
            onClick={() => void toggleSeen(release.provider, release.id)}
            aria-pressed={isSeen}
            aria-label={isSeen ? t('release.markUnseen') : t('release.markSeen')}
            title={isSeen ? t('release.markUnseen') : t('release.markSeen')}
            className={`icon-btn ${isSeen ? 'icon-btn-success' : ''}`}
          >
            <IconCheck />
          </button>
        </div>
      </div>
    </article>
  )
}
