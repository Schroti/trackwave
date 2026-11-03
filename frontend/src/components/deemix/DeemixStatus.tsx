import { useLanguage } from '../../contexts/LanguageContext'
import type { DeemixConnectionStatus } from '../../services/api'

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

  return (
    <p
      className={`inline-flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted ${className}`}
      title={deemix.error}
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {deemix.loggedIn ? (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dotClass}`} />
        ) : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
      </span>
      {text}
    </p>
  )
}
