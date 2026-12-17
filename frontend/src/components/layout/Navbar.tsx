import type { ComponentType, SVGProps } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useLanguage } from '../../contexts/LanguageContext'
import { useTheme } from '../../contexts/ThemeContext'
import { useWantedReleasesStore } from '../../store/useWantedReleasesStore'
import {
  IconDownload,
  IconHome,
  IconLibrary,
  IconMoon,
  IconSearch,
  IconSettings,
  IconSparkles,
  IconSun,
  IconUsers,
  LogoMark,
} from '../ui/icons'

interface NavItem {
  to: string
  labelKey: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
  end?: boolean
}

const navItems: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: IconHome, end: true },
  { to: '/weekly', labelKey: 'nav.weekly', icon: IconSparkles },
  { to: '/search', labelKey: 'nav.search', icon: IconSearch },
  { to: '/artists', labelKey: 'nav.artists', icon: IconUsers },
  { to: '/downloads', labelKey: 'nav.downloads', icon: IconDownload },
  { to: '/library', labelKey: 'nav.library', icon: IconLibrary },
]

function useOpenDownloadsCount() {
  return useWantedReleasesStore((state) => state.items.filter((item) => item.download?.status !== 'completed').length)
}

function CountBadge({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) {
    return null
  }

  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1 text-[11px] leading-none font-bold text-white ${className}`}
    >
      {count}
    </span>
  )
}

export function Navbar() {
  const { t } = useLanguage()
  const { theme, toggleTheme } = useTheme()
  const openDownloadsCount = useOpenDownloadsCount()

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-page/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-3 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2.5">
          <LogoMark className="h-8 w-8 shrink-0 drop-shadow-sm" />
          <span className="font-display text-xl font-semibold tracking-tight text-fg">{t('nav.title')}</span>
        </Link>

        <nav className="ml-4 hidden items-center gap-1 md:flex">
          {navItems.map(({ to, labelKey, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={t(labelKey)}
              className={({ isActive }) =>
                `inline-flex h-9 items-center gap-2 rounded-full px-3 whitespace-nowrap text-sm font-semibold transition xl:px-4 ${
                  isActive ? 'bg-accent text-white' : 'text-muted hover:bg-hover hover:text-fg'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span className="hidden xl:inline">{t(labelKey)}</span>
              {to === '/downloads' ? <CountBadge count={openDownloadsCount} /> : null}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
            title={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-hover hover:text-fg"
          >
            {theme === 'dark' ? <IconSun className="h-[18px] w-[18px]" /> : <IconMoon className="h-[18px] w-[18px]" />}
          </button>

          <NavLink
            to="/settings"
            aria-label={t('nav.settings')}
            title={t('nav.settings')}
            className={({ isActive }) =>
              `inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
                isActive ? 'bg-accent text-white' : 'text-muted hover:bg-hover hover:text-fg'
              }`
            }
          >
            <IconSettings className="h-[18px] w-[18px]" />
          </NavLink>
        </div>
      </div>
    </header>
  )
}

// Phone navigation: the top bar has no room for the page links, so they move to a bottom tab bar.
export function MobileTabBar() {
  const { t } = useLanguage()
  const openDownloadsCount = useOpenDownloadsCount()

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-page/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
      <div className="grid grid-cols-6">
        {navItems.map(({ to, labelKey, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `group flex flex-col items-center gap-1 pt-2 pb-2.5 text-[11px] font-semibold transition ${
                isActive ? 'text-accent-fg' : 'text-subtle hover:text-fg'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                    isActive ? 'bg-accent-soft' : ''
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {to === '/downloads' ? (
                    <CountBadge count={openDownloadsCount} className="absolute -top-1 right-1" />
                  ) : null}
                </span>
                {t(labelKey)}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
