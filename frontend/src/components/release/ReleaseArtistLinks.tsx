import { Link } from 'react-router-dom'
import { useLanguage } from '../../contexts/LanguageContext'
import type { Release } from '../../types'
import { getReleaseArtists } from '../../utils/releaseArtists'

interface ReleaseArtistLinksProps {
  release: Release
  linkClassName?: string
}

export function ReleaseArtistLinks({ release, linkClassName = '' }: ReleaseArtistLinksProps) {
  const { t } = useLanguage()

  return (
    <>
      {getReleaseArtists(release).map((artist, index) => (
        <span key={artist.id}>
          {index > 0 ? ', ' : null}
          <Link
            to={`/artist/${artist.id}`}
            title={t('release.showArtist')}
            className={`transition hover:text-accent-fg ${linkClassName}`}
          >
            {artist.name}
          </Link>
        </span>
      ))}
    </>
  )
}
