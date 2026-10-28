import { useEffect, useState } from 'react'
import { useLanguage } from '../../contexts/LanguageContext'
import { copyToClipboard } from '../../utils/clipboard'

interface CopyMbidButtonProps {
  mbid: string
}

const COPIED_FEEDBACK_MS = 1500

export function CopyMbidButton({ mbid }: CopyMbidButtonProps) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) {
      return
    }

    const timeout = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
    return () => clearTimeout(timeout)
  }, [copied])

  const label = copied ? t('musicbrainz.copied') : `${t('musicbrainz.copyMbid')}: ${mbid}`

  return (
    <button
      type="button"
      onClick={() => {
        void copyToClipboard(mbid).then((ok) => {
          if (ok) {
            setCopied(true)
          } else {
            // Clipboard blocked by the browser: show the ID preselected so it can be copied by hand.
            window.prompt(t('musicbrainz.copyMbid'), mbid)
          }
        })
      }}
      aria-label={label}
      title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark-border-primary"
    >
      {copied ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5 text-emerald-600" aria-hidden="true">
          <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  )
}
