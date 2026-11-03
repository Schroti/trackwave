import { useLanguage } from '../../contexts/LanguageContext'
import { Spinner } from './Spinner'
import { IconSearch, IconX } from './icons'

interface SearchBarProps {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  isLoading?: boolean
  size?: 'md' | 'lg'
  autoFocus?: boolean
}

export function SearchBar({
  label,
  placeholder,
  value,
  onChange,
  isLoading = false,
  size = 'md',
  autoFocus = false,
}: SearchBarProps) {
  const { t } = useLanguage()
  const isLarge = size === 'lg'

  return (
    <div className="relative">
      <IconSearch
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-subtle ${
          isLarge ? 'left-4 h-5 w-5' : 'left-3.5 h-4 w-4'
        }`}
      />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        className={`field ${isLarge ? 'h-14 rounded-2xl pr-12 pl-12 text-base' : 'h-10 pr-10 pl-10 text-sm'}`}
      />
      <span className={`absolute top-1/2 flex -translate-y-1/2 items-center ${isLarge ? 'right-4' : 'right-3'}`}>
        {isLoading ? (
          <Spinner className="h-4 w-4 text-accent-fg" />
        ) : value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label={t('actions.clear')}
            title={t('actions.clear')}
            className="rounded-full p-1 text-subtle transition hover:bg-hover hover:text-fg"
          >
            <IconX className="h-4 w-4" />
          </button>
        ) : null}
      </span>
    </div>
  )
}
