import { useLanguage } from '../../contexts/LanguageContext'
import type { BeetsConnectionStatus } from '../../services/api'
import { StatusPill } from '../ui/StatusPill'

interface BeetsStatusProps {
  beets: BeetsConnectionStatus | null
  // Hidden by default when no import API is set up, since imports are optional.
  showUnconfigured?: boolean
  className?: string
}

export function BeetsStatus({ beets, showUnconfigured = false, className = '' }: BeetsStatusProps) {
  const { t } = useLanguage()

  if (!beets || (!beets.configured && !showUnconfigured)) {
    return null
  }

  const [dotClass, text] = !beets.configured
    ? ['bg-slate-400', t('settings.beetsNotConfigured')]
    : beets.reachable
      ? ['bg-emerald-500', beets.busy ? t('downloads.beetsBusy') : t('downloads.beetsReady')]
      : ['bg-red-500', t('downloads.beetsUnreachable')]

  return <StatusPill dotClass={dotClass} text={text} live={beets.reachable} title={beets.error} className={className} />
}
