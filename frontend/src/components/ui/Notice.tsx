import type { PropsWithChildren } from 'react'
import { IconCheck, IconInfo, IconWarning } from './icons'

type NoticeTone = 'info' | 'success' | 'error'

interface NoticeProps {
  tone?: NoticeTone
}

const toneClasses: Record<NoticeTone, string> = {
  info: 'border-accent/25 bg-accent-soft text-accent-fg',
  success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  error: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
}

const toneIcons: Record<NoticeTone, typeof IconInfo> = {
  info: IconInfo,
  success: IconCheck,
  error: IconWarning,
}

export function Notice({ tone = 'info', children }: PropsWithChildren<NoticeProps>) {
  const Icon = toneIcons[tone]

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-semibold ${toneClasses[tone]}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}
