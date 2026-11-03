import { useLanguage } from '../../contexts/LanguageContext'
import { IconRefresh } from '../ui/icons'

interface MusicbrainzRecheckButtonProps {
  onRecheck: () => void
  isRechecking: boolean
}

export function MusicbrainzRecheckButton({ onRecheck, isRechecking }: MusicbrainzRecheckButtonProps) {
  const { t } = useLanguage()

  return (
    <button
      type="button"
      onClick={onRecheck}
      disabled={isRechecking}
      aria-label={t('musicbrainz.recheck')}
      title={t('musicbrainz.recheck')}
      className="icon-btn"
    >
      <IconRefresh className={isRechecking ? 'animate-spin' : ''} />
    </button>
  )
}
