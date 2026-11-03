import { useEffect, useState } from 'react'
import { useLanguage } from '../../contexts/LanguageContext'
import { copyToClipboard } from '../../utils/clipboard'
import { IconCheck, IconCopy } from '../ui/icons'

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
      className="icon-btn"
    >
      {copied ? <IconCheck className="text-emerald-600 dark:text-emerald-400" /> : <IconCopy />}
    </button>
  )
}
