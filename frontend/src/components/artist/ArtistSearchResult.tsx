import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../../contexts/LanguageContext'
import { useArtistStore } from '../../store/useArtistStore'
import type { Artist } from '../../types'
import { FollowButton } from '../ui/FollowButton'
import { Notice } from '../ui/Notice'
import { ArtistCardLayout } from './ArtistCard'

interface ArtistSearchResultProps {
  artist: Artist
}

export function ArtistSearchResult({ artist }: ArtistSearchResultProps) {
  const { t } = useLanguage()
  const followArtist = useArtistStore((state) => state.followArtist)
  const unfollowArtist = useArtistStore((state) => state.unfollowArtist)
  const isFollowing = useArtistStore((state) => state.isFollowing(artist.id))
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showSyncNotice, setShowSyncNotice] = useState(false)
  const noticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current) {
        clearTimeout(noticeTimeoutRef.current)
      }
    }
  }, [])

  const handleToggle = async () => {
    if (isSubmitting) {
      return
    }

    setIsSubmitting(true)

    try {
      if (isFollowing) {
        await unfollowArtist(artist.id)
        setShowSyncNotice(false)
        return
      }

      await followArtist(artist)
      setShowSyncNotice(true)

      if (noticeTimeoutRef.current) {
        clearTimeout(noticeTimeoutRef.current)
      }

      noticeTimeoutRef.current = setTimeout(() => {
        setShowSyncNotice(false)
      }, 12000)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <ArtistCardLayout
      artist={artist}
      subtitle={artist.genres.length ? artist.genres.join(', ') : null}
      action={
        <FollowButton isFollowing={isFollowing} isLoading={isSubmitting} size="sm" onClick={() => void handleToggle()} />
      }
      footer={showSyncNotice ? <Notice>{t('actions.syncInBackground')}</Notice> : null}
    />
  )
}
