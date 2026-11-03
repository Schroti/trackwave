import { useLanguage } from '../../contexts/LanguageContext'
import { Spinner } from './Spinner'
import { IconPlus } from './icons'

interface FollowButtonProps {
  isFollowing: boolean
  onClick: () => void
  isLoading?: boolean
  size?: 'sm' | 'md'
}

export function FollowButton({ isFollowing, onClick, isLoading = false, size = 'md' }: FollowButtonProps) {
  const { t } = useLanguage()

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isLoading}
      aria-pressed={isFollowing}
      className={`btn ${size === 'sm' ? 'btn-sm' : ''} ${isFollowing ? 'btn-outline' : 'btn-primary'}`}
    >
      {isLoading ? <Spinner className="h-3.5 w-3.5" /> : isFollowing ? null : <IconPlus />}
      {isFollowing ? t('actions.unfollow') : t('actions.follow')}
    </button>
  )
}
