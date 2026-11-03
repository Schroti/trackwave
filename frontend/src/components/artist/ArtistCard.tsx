import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../../contexts/LanguageContext'
import { useArtistStore } from '../../store/useArtistStore'
import type { Artist } from '../../types'
import { Artwork } from '../ui/Artwork'
import { FollowButton } from '../ui/FollowButton'

interface ArtistCardLayoutProps {
  artist: Artist
  subtitle?: ReactNode
  action: ReactNode
  footer?: ReactNode
}

// Shared card for followed artists and search results. The name link stretches over the whole card;
// the action sits above it so it stays clickable.
export function ArtistCardLayout({ artist, subtitle, action, footer }: ArtistCardLayoutProps) {
  return (
    <article className="card relative p-3 transition hover:border-line-strong">
      <div className="flex items-center gap-4">
        <Artwork
          src={artist.imageUrl}
          alt=""
          fallback={<span className="font-display text-lg font-bold">{artist.name.slice(0, 2).toUpperCase()}</span>}
          className="h-16 w-16 shrink-0 rounded-xl"
        />

        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-base font-semibold text-fg">
            <Link
              to={`/artist/${artist.id}`}
              className="rounded-sm after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:text-accent-fg"
            >
              {artist.name}
            </Link>
          </h3>
          {subtitle ? <p className="mt-0.5 truncate text-sm text-muted">{subtitle}</p> : null}
        </div>

        <div className="relative shrink-0">{action}</div>
      </div>
      {footer ? <div className="relative mt-3">{footer}</div> : null}
    </article>
  )
}

interface ArtistCardProps {
  artist: Artist
}

export function ArtistCard({ artist }: ArtistCardProps) {
  const { t, locale } = useLanguage()
  const unfollowArtist = useArtistStore((state) => state.unfollowArtist)
  const followedAt = Date.parse(artist.followedAt)

  return (
    <ArtistCardLayout
      artist={artist}
      subtitle={
        artist.genres.length
          ? artist.genres.join(', ')
          : Number.isNaN(followedAt)
            ? null
            : `${t('artists.followedSince')} ${new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(followedAt)}`
      }
      action={<FollowButton isFollowing size="sm" onClick={() => void unfollowArtist(artist.id)} />}
    />
  )
}
