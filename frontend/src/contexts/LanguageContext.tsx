import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react'
import { translations, type SupportedLanguage } from '../i18n/translations'

interface LanguageContextValue {
  language: SupportedLanguage
  // BCP 47 locale for Intl date/number formatting.
  locale: string
  t: (key: string) => string
  toggleLanguage: () => void
}

const STORAGE_KEY = 'trackwave-language'
const LanguageContext = createContext<LanguageContextValue | null>(null)

export function LanguageProvider({ children }: PropsWithChildren) {
  const [language, setLanguage] = useState<SupportedLanguage>(() =>
    localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'de',
  )

  useEffect(() => {
    document.documentElement.lang = language
    localStorage.setItem(STORAGE_KEY, language)
  }, [language])

  const value = useMemo<LanguageContextValue>(() => {
    const t = (key: string): string => {
      const segments = key.split('.')
      let current: unknown = translations[language]

      for (const segment of segments) {
        if (typeof current !== 'object' || current === null || !(segment in current)) {
          return key
        }
        current = (current as Record<string, unknown>)[segment]
      }

      return typeof current === 'string' ? current : key
    }

    return {
      language,
      locale: language === 'de' ? 'de-DE' : 'en-US',
      t,
      toggleLanguage: () => setLanguage((prev) => (prev === 'de' ? 'en' : 'de')),
    }
  }, [language])

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const context = useContext(LanguageContext)

  if (!context) {
    throw new Error('useLanguage must be used within LanguageProvider')
  }

  return context
}
