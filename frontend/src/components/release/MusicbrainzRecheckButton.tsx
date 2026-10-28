import { useLanguage } from '../../contexts/LanguageContext'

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
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60 dark-border-primary"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className={`h-5 w-5 ${isRechecking ? 'animate-spin' : ''}`}
        aria-hidden="true"
      >
        <path
          d="M21 12a9 9 0 0 1-15.36 6.36L3 16m0 5v-5h5M3 12a9 9 0 0 1 15.36-6.36L21 8m0-5v5h-5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}
