import { useLanguage } from '../../contexts/LanguageContext'
import { IconWarning } from '../ui/icons'

interface MusicbrainzLinkButtonProps {
  href: string
  tooltip: string
  found: boolean
  // Found, but only by barcode: the release exists in MusicBrainz without a link to this URL.
  unlinked?: boolean
  size?: 'icon' | 'pill'
}

export function MusicbrainzLinkButton({
  href,
  tooltip,
  found,
  unlinked = false,
  size = 'icon',
}: MusicbrainzLinkButtonProps) {
  const { t } = useLanguage()
  const icon = found ? (
    <img src="/icons/musicbrainz.svg" alt="" aria-hidden="true" className="h-4 w-4" />
  ) : (
    <IconWarning />
  )

  if (size === 'pill') {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title={tooltip}
        className={`btn ${!found ? 'btn-warning' : unlinked ? 'btn-outline icon-btn-warning-outline' : 'btn-outline'}`}
      >
        {icon}
        {t('musicbrainz.label')}
      </a>
    )
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={tooltip}
      title={tooltip}
      className={`icon-btn ${!found ? 'icon-btn-warning' : unlinked ? 'icon-btn-warning-outline' : ''}`}
    >
      {icon}
    </a>
  )
}
