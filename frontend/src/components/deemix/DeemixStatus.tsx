import { useLanguage } from '../../contexts/LanguageContext'
import type { DeemixConnectionStatus } from '../../services/api'
import { StatusPill } from '../ui/StatusPill'

interface DeemixStatusProps {
  deemix: DeemixConnectionStatus | null
  className?: string
}

export function DeemixStatus({ deemix, className = '' }: DeemixStatusProps) {
  const { t } = useLanguage()

  if (!deemix) {
    return null
  }

  const [dotClass, text] = !deemix.configured
    ? ['bg-slate-400', t('downloads.deemixNotConfigured')]
    : deemix.loggedIn
      ? ['bg-emerald-500', `${t('downloads.deemixConnected')}${deemix.userName ? ` (${deemix.userName})` : ''}`]
      : ['bg-red-500', `${deemix.reachable ? t('downloads.deemixLoginFailed') : t('downloads.deemixUnreachable')}`]

  return <StatusPill dotClass={dotClass} text={text} live={deemix.loggedIn} title={deemix.error} className={className} />
}
