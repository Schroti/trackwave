import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { BeetsStatus } from '../components/beets/BeetsStatus'
import { DeemixStatus } from '../components/deemix/DeemixStatus'
import { PlaylistWatchForm } from '../components/settings/PlaylistWatchForm'
import { BrandIcon } from '../components/ui/BrandIcon'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { Spinner } from '../components/ui/Spinner'
import { StatusPill } from '../components/ui/StatusPill'
import {
  IconDownload,
  IconInbox,
  IconKey,
  IconLibrary,
  IconMusic,
  IconRefresh,
  IconSparkles,
  IconSun,
  IconSync,
} from '../components/ui/icons'
import { useLanguage } from '../contexts/LanguageContext'
import { useTheme, type ThemeMode } from '../contexts/ThemeContext'
import type { SupportedLanguage } from '../i18n/translations'
import {
  fetchBeetsSettings,
  fetchBeetsStatus,
  fetchDeemixSettings,
  fetchDeemixStatus,
  fetchNavidromeSettings,
  fetchNavidromeStatus,
  fetchWeeklySettings,
  saveBeetsSettings,
  saveDeemixSettings,
  saveNavidromeSettings,
  saveWeeklySettings,
  type BeetsConnectionStatus,
  type BeetsSettings,
  type DeemixConnectionStatus,
  type DeemixSettings,
  type MusicProvider,
  type NavidromeConnectionStatus,
  type NavidromeSettings,
  type WeeklySettingsResponse,
} from '../services/api'
import { useArtistStore } from '../store/useArtistStore'
import { useLibraryStore } from '../store/useLibraryStore'
import { useWantedReleasesStore } from '../store/useWantedReleasesStore'

interface SettingsSectionProps {
  icon: ReactNode
  title: string
  description?: string
  children: ReactNode
}

function SettingsSection({ icon, title, description, children }: SettingsSectionProps) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-fg">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold text-fg">{title}</h2>
          {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
        </div>
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

function SettingRow({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-fg">{label}</p>
        {hint ? <p className="mt-0.5 text-xs text-subtle">{hint}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function EnvBadge({ variable }: { variable: string }) {
  const { t } = useLanguage()

  return (
    <span className="chip chip-neutral" title={t('settings.fromEnv')}>
      {t('settings.fromEnv')}: <code className="font-mono">{variable}</code>
    </span>
  )
}

function DeemixSettingsForm() {
  const { t } = useLanguage()
  const refreshWantedReleases = useWantedReleasesStore((state) => state.refresh)
  const [settings, setSettings] = useState<DeemixSettings | null>(null)
  const [connection, setConnection] = useState<DeemixConnectionStatus | null>(null)
  const [url, setUrl] = useState('')
  const [arl, setArl] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    let active = true

    void Promise.all([fetchDeemixSettings(), fetchDeemixStatus()])
      .then(([loadedSettings, status]) => {
        if (active) {
          setSettings(loadedSettings)
          setUrl(loadedSettings.url)
          setConnection(status)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setResult({ ok: false, message: error instanceof Error ? error.message : '' })
        }
      })

    return () => {
      active = false
    }
  }, [])

  const save = async (update: { url?: string | null; arl?: string | null }) => {
    setIsSaving(true)
    setResult(null)

    try {
      const response = await saveDeemixSettings(update)
      setSettings(response.settings)
      setUrl(response.settings.url)
      setArl('')
      setConnection(response.connection)
      setResult({ ok: true, message: t('settings.saved') })
      void refreshWantedReleases()
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()

    // Only send what changed, so an unchanged URL from the environment isn't copied into the settings.
    const update: { url?: string | null; arl?: string | null } = {}

    if (url.trim() !== (settings?.url ?? '')) {
      update.url = url.trim() || null
    }

    if (arl.trim()) {
      update.arl = arl.trim()
    }

    void save(update)
  }

  const handleTest = async () => {
    setIsTesting(true)
    setResult(null)

    try {
      setConnection(await fetchDeemixStatus())
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsTesting(false)
    }
  }

  if (!settings) {
    return result ? (
      <Notice tone="error">{result.message || t('errors.generic')}</Notice>
    ) : (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
      </div>
    )
  }

  const arlPlaceholder = settings.arlSet
    ? `${t('settings.arlStored')} …${settings.arlHint ?? ''}`
    : t('settings.arlPlaceholder')

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <DeemixStatus deemix={connection} />
        <button
          type="button"
          onClick={() => void handleTest()}
          disabled={isTesting}
          className="btn btn-sm btn-outline"
        >
          <IconRefresh className={isTesting ? 'animate-spin' : ''} />
          {t('settings.test')}
        </button>
      </div>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('settings.deemixUrl')}
          {settings.urlSource === 'env' && url === settings.url ? <EnvBadge variable="DEEMIX_URL" /> : null}
        </span>
        <input
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="http://192.168.1.10:6595"
          className="field h-10 px-3.5 text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">{t('settings.deemixUrlHint')}</span>
      </label>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('settings.arl')}
          {settings.arlSource === 'env' ? <EnvBadge variable="DEEMIX_ARL" /> : null}
        </span>
        <input
          type="password"
          value={arl}
          onChange={(event) => setArl(event.target.value)}
          placeholder={arlPlaceholder}
          className="field h-10 px-3.5 font-mono text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">
          {t('settings.arlHint')} {settings.arlSet ? t('settings.arlKeep') : null}
        </span>
      </label>

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <button type="submit" disabled={isSaving} className="btn btn-primary">
          {isSaving ? <Spinner className="h-3.5 w-3.5" /> : null}
          {isSaving ? t('settings.saving') : t('settings.save')}
        </button>
        {settings.arlSource === 'settings' ? (
          <button
            type="button"
            onClick={() => void save({ arl: null })}
            disabled={isSaving}
            className="btn btn-outline"
          >
            <IconKey />
            {t('settings.removeArl')}
          </button>
        ) : null}
      </div>
    </form>
  )
}

function BeetsSettingsForm() {
  const { t } = useLanguage()
  const refreshWantedReleases = useWantedReleasesStore((state) => state.refresh)
  const [settings, setSettings] = useState<BeetsSettings | null>(null)
  const [connection, setConnection] = useState<BeetsConnectionStatus | null>(null)
  const [url, setUrl] = useState('')
  const [deemixDir, setDeemixDir] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    let active = true

    void Promise.all([fetchBeetsSettings(), fetchBeetsStatus()])
      .then(([loadedSettings, status]) => {
        if (active) {
          setSettings(loadedSettings)
          setUrl(loadedSettings.url)
          setDeemixDir(loadedSettings.deemixDir)
          setConnection(status)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setResult({ ok: false, message: error instanceof Error ? error.message : '' })
        }
      })

    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setIsSaving(true)
    setResult(null)

    // Only send what changed, so values from the environment aren't copied into the settings.
    const update: { url?: string | null; deemixDir?: string | null } = {}

    if (url.trim() !== (settings?.url ?? '')) {
      update.url = url.trim() || null
    }

    if (deemixDir.trim() !== (settings?.deemixDir ?? '')) {
      update.deemixDir = deemixDir.trim() || null
    }

    try {
      const response = await saveBeetsSettings(update)
      setSettings(response.settings)
      setUrl(response.settings.url)
      setDeemixDir(response.settings.deemixDir)
      setConnection(response.connection)
      setResult({ ok: true, message: t('settings.saved') })
      void refreshWantedReleases()
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsSaving(false)
    }
  }

  const handleTest = async () => {
    setIsTesting(true)
    setResult(null)

    try {
      setConnection(await fetchBeetsStatus())
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsTesting(false)
    }
  }

  if (!settings) {
    return result ? (
      <Notice tone="error">{result.message || t('errors.generic')}</Notice>
    ) : (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
      </div>
    )
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <BeetsStatus beets={connection} showUnconfigured />
        <button
          type="button"
          onClick={() => void handleTest()}
          disabled={isTesting}
          className="btn btn-sm btn-outline"
        >
          <IconRefresh className={isTesting ? 'animate-spin' : ''} />
          {t('settings.test')}
        </button>
      </div>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('settings.beetsUrl')}
          {settings.urlSource === 'env' && url === settings.url ? <EnvBadge variable="BEETS_IMPORT_URL" /> : null}
        </span>
        <input
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="http://192.168.1.10:8338"
          className="field h-10 px-3.5 text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">{t('settings.beetsUrlHint')}</span>
      </label>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('settings.beetsDeemixDir')}
          {settings.deemixDirSource === 'env' && deemixDir === settings.deemixDir ? (
            <EnvBadge variable="BEETS_DEEMIX_DIR" />
          ) : null}
        </span>
        <input
          type="text"
          value={deemixDir}
          onChange={(event) => setDeemixDir(event.target.value)}
          placeholder="/downloads/deemix"
          className="field h-10 px-3.5 font-mono text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">{t('settings.beetsDeemixDirHint')}</span>
      </label>

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <button type="submit" disabled={isSaving} className="btn btn-primary">
          {isSaving ? <Spinner className="h-3.5 w-3.5" /> : null}
          {isSaving ? t('settings.saving') : t('settings.save')}
        </button>
      </div>
    </form>
  )
}

function NavidromeStatus({ status }: { status: NavidromeConnectionStatus | null }) {
  const { t } = useLanguage()

  if (!status) {
    return null
  }

  const [dotClass, text] = !status.configured
    ? ['bg-slate-400', t('settings.navidromeNotConfigured')]
    : status.reachable
      ? ['bg-emerald-500', `${t('settings.navidromeConnected')} (${status.albumCount ?? 0} ${t('settings.navidromeAlbums')})`]
      : ['bg-red-500', t('settings.navidromeUnreachable')]

  return <StatusPill dotClass={dotClass} text={text} live={status.reachable} title={status.error} />
}

function NavidromeSettingsForm() {
  const { t } = useLanguage()
  const hydrateLibrary = useLibraryStore((state) => state.hydrate)
  const [settings, setSettings] = useState<NavidromeSettings | null>(null)
  const [connection, setConnection] = useState<NavidromeConnectionStatus | null>(null)
  const [url, setUrl] = useState('')
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    let active = true

    void Promise.all([fetchNavidromeSettings(), fetchNavidromeStatus()])
      .then(([loadedSettings, status]) => {
        if (active) {
          setSettings(loadedSettings)
          setUrl(loadedSettings.url)
          setUser(loadedSettings.user)
          setConnection(status)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setResult({ ok: false, message: error instanceof Error ? error.message : '' })
        }
      })

    return () => {
      active = false
    }
  }, [])

  const save = async (update: { url?: string | null; user?: string | null; password?: string | null }) => {
    setIsSaving(true)
    setResult(null)

    try {
      const response = await saveNavidromeSettings(update)
      setSettings(response.settings)
      setUrl(response.settings.url)
      setUser(response.settings.user)
      setPassword('')
      setConnection(response.connection)
      setResult({ ok: true, message: t('settings.saved') })
      void hydrateLibrary()
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()

    // Only send what changed, so values from the environment aren't copied into the settings.
    const update: { url?: string | null; user?: string | null; password?: string | null } = {}

    if (url.trim() !== (settings?.url ?? '')) {
      update.url = url.trim() || null
    }

    if (user.trim() !== (settings?.user ?? '')) {
      update.user = user.trim() || null
    }

    if (password) {
      update.password = password
    }

    void save(update)
  }

  const handleTest = async () => {
    setIsTesting(true)
    setResult(null)

    try {
      setConnection(await fetchNavidromeStatus())
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsTesting(false)
    }
  }

  if (!settings) {
    return result ? (
      <Notice tone="error">{result.message || t('errors.generic')}</Notice>
    ) : (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <NavidromeStatus status={connection} />
        <button
          type="button"
          onClick={() => void handleTest()}
          disabled={isTesting}
          className="btn btn-sm btn-outline"
        >
          <IconRefresh className={isTesting ? 'animate-spin' : ''} />
          {t('settings.test')}
        </button>
      </div>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('settings.navidromeUrl')}
          {settings.urlSource === 'env' && url === settings.url ? <EnvBadge variable="NAVIDROME_URL" /> : null}
        </span>
        <input
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="http://192.168.1.10:4533"
          className="field h-10 px-3.5 text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">{t('settings.navidromeUrlHint')}</span>
      </label>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block space-y-2">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {t('settings.navidromeUser')}
            {settings.userSource === 'env' && user === settings.user ? <EnvBadge variable="NAVIDROME_USER" /> : null}
          </span>
          <input
            type="text"
            value={user}
            onChange={(event) => setUser(event.target.value)}
            className="field h-10 px-3.5 text-sm"
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <label className="block space-y-2">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {t('settings.navidromePassword')}
            {settings.passwordSource === 'env' ? <EnvBadge variable="NAVIDROME_PASSWORD" /> : null}
          </span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={
              settings.passwordSet ? t('settings.navidromePasswordStored') : t('settings.navidromePasswordPlaceholder')
            }
            className="field h-10 px-3.5 text-sm"
            autoComplete="new-password"
          />
        </label>
      </div>
      <p className="-mt-2 text-xs text-subtle">
        {t('settings.navidromePasswordHint')} {settings.passwordSet ? t('settings.navidromePasswordKeep') : null}
      </p>

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <button type="submit" disabled={isSaving} className="btn btn-primary">
          {isSaving ? <Spinner className="h-3.5 w-3.5" /> : null}
          {isSaving ? t('settings.saving') : t('settings.save')}
        </button>
        {settings.passwordSource === 'settings' ? (
          <button
            type="button"
            onClick={() => void save({ password: null })}
            disabled={isSaving}
            className="btn btn-outline"
          >
            <IconKey />
            {t('settings.removeNavidromePassword')}
          </button>
        ) : null}
      </div>
    </form>
  )
}

function MalojaStatusPill({ status }: { status: WeeklySettingsResponse['maloja'] | null }) {
  const { t } = useLanguage()

  if (!status) {
    return null
  }

  const [dotClass, text] = !status.configured
    ? ['bg-slate-400', t('weeklySettings.malojaNotConfigured')]
    : status.reachable
      ? ['bg-emerald-500', `${t('weeklySettings.malojaConnected')}${status.version ? ` (${status.version})` : ''}`]
      : ['bg-red-500', t('weeklySettings.malojaUnreachable')]

  return <StatusPill dotClass={dotClass} text={text} live={status.reachable} title={status.error} />
}

type WeeklySettingsUpdate = Parameters<typeof saveWeeklySettings>[0]

function WeeklySettingsForm() {
  const { t } = useLanguage()
  const [data, setData] = useState<WeeklySettingsResponse | null>(null)
  const [malojaUrl, setMalojaUrl] = useState('')
  const [lastfmKey, setLastfmKey] = useState('')
  const [malojaPassword, setMalojaPassword] = useState('')
  const [size, setSize] = useState(30)
  const [underground, setUnderground] = useState(1)
  const [isSaving, setIsSaving] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const apply = (response: WeeklySettingsResponse) => {
    setData(response)
    setMalojaUrl(response.settings.malojaUrl)
    setLastfmKey('')
    setMalojaPassword('')
    setSize(response.settings.size)
    setUnderground(response.settings.underground)
  }

  useEffect(() => {
    let active = true

    fetchWeeklySettings()
      .then((response) => {
        if (active) {
          apply(response)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setResult({ ok: false, message: error instanceof Error ? error.message : '' })
        }
      })

    return () => {
      active = false
    }
  }, [])

  const save = async (update: WeeklySettingsUpdate) => {
    setIsSaving(true)
    setResult(null)

    try {
      apply(await saveWeeklySettings(update))
      setResult({ ok: true, message: t('settings.saved') })
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsSaving(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()

    if (!data) {
      return
    }

    // Only send what changed, so values from the environment aren't copied into the settings.
    const update: WeeklySettingsUpdate = {}

    if (malojaUrl.trim() !== data.settings.malojaUrl) {
      update.malojaUrl = malojaUrl.trim() || null
    }

    if (lastfmKey.trim()) {
      update.lastfmApiKey = lastfmKey.trim()
    }

    if (malojaPassword) {
      update.malojaPassword = malojaPassword
    }

    if (size !== data.settings.size) {
      update.size = size
    }

    if (underground !== data.settings.underground) {
      update.underground = underground
    }

    void save(update)
  }

  const handleTest = async () => {
    setIsTesting(true)
    setResult(null)

    try {
      const response = await fetchWeeklySettings()
      setData((current) => (current ? { ...current, maloja: response.maloja } : response))
    } catch (error) {
      setResult({ ok: false, message: error instanceof Error ? error.message : t('errors.generic') })
    } finally {
      setIsTesting(false)
    }
  }

  if (!data) {
    return result ? (
      <Notice tone="error">{result.message || t('errors.generic')}</Notice>
    ) : (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
      </div>
    )
  }

  const { settings } = data

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <MalojaStatusPill status={data.maloja} />
        <button type="button" onClick={() => void handleTest()} disabled={isTesting} className="btn btn-sm btn-outline">
          <IconRefresh className={isTesting ? 'animate-spin' : ''} />
          {t('settings.test')}
        </button>
      </div>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('weeklySettings.malojaUrl')}
          {settings.malojaUrlSource === 'env' && malojaUrl === settings.malojaUrl ? (
            <EnvBadge variable="MALOJA_URL" />
          ) : null}
        </span>
        <input
          type="url"
          value={malojaUrl}
          onChange={(event) => setMalojaUrl(event.target.value)}
          placeholder="http://192.168.1.10:42010"
          className="field h-10 px-3.5 text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">{t('weeklySettings.malojaUrlHint')}</span>
      </label>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('weeklySettings.malojaPassword')}
          {settings.malojaPasswordSource === 'env' ? <EnvBadge variable="MALOJA_PASSWORD" /> : null}
        </span>
        <input
          type="password"
          value={malojaPassword}
          onChange={(event) => setMalojaPassword(event.target.value)}
          placeholder={settings.malojaPasswordSet ? t('weeklySettings.lastfmKeyStored') : ''}
          className="field h-10 px-3.5 text-sm"
          autoComplete="new-password"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">
          {t('weeklySettings.malojaPasswordHint')} {settings.malojaPasswordSet ? t('weeklySettings.malojaPasswordKeep') : null}
        </span>
      </label>

      <label className="block space-y-2">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          {t('weeklySettings.lastfmKey')}
          {settings.lastfmKeySource === 'env' ? <EnvBadge variable="LASTFM_API_KEY" /> : null}
        </span>
        <input
          type="password"
          value={lastfmKey}
          onChange={(event) => setLastfmKey(event.target.value)}
          placeholder={settings.lastfmKeySet ? t('weeklySettings.lastfmKeyStored') : t('weeklySettings.lastfmKeyPlaceholder')}
          className="field h-10 px-3.5 text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <span className="block text-xs text-subtle">
          {t('weeklySettings.lastfmKeyHint')} {settings.lastfmKeySet ? t('weeklySettings.lastfmKeyKeep') : null}
        </span>
      </label>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block space-y-2">
          <span className="flex items-center justify-between gap-2 text-sm font-semibold text-fg">
            {t('weeklySettings.size')}
            <span className="font-mono text-muted">{size}</span>
          </span>
          <input
            type="range"
            min={10}
            max={60}
            step={5}
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
            className="w-full accent-accent"
          />
        </label>

        <label className="block space-y-2">
          <span className="flex items-center justify-between gap-2 text-sm font-semibold text-fg">
            {t('weeklySettings.underground')}
            <span className="font-mono text-muted">{underground.toFixed(1)}</span>
          </span>
          <input
            type="range"
            min={0}
            max={3}
            step={0.5}
            value={underground}
            onChange={(event) => setUnderground(Number(event.target.value))}
            className="w-full accent-accent"
          />
          <span className="block text-xs text-subtle">{t('weeklySettings.undergroundHint')}</span>
        </label>
      </div>

      <label className="flex items-start gap-2.5 text-sm text-fg">
        <input
          type="checkbox"
          checked={settings.deezerPlaylist}
          onChange={(event) => void save({ deezerPlaylist: event.target.checked })}
          disabled={isSaving}
          className="mt-0.5 h-4 w-4 accent-accent"
        />
        <span>
          {t('weeklySettings.deezerPlaylist')}
          <span className="block text-xs text-subtle">{t('weeklySettings.deezerPlaylistHint')}</span>
        </span>
      </label>

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <button type="submit" disabled={isSaving} className="btn btn-primary">
          {isSaving ? <Spinner className="h-3.5 w-3.5" /> : null}
          {isSaving ? t('settings.saving') : t('settings.save')}
        </button>
        {settings.lastfmKeySource === 'settings' ? (
          <button
            type="button"
            onClick={() => void save({ lastfmApiKey: null })}
            disabled={isSaving}
            className="btn btn-outline"
          >
            <IconKey />
            {t('weeklySettings.removeLastfmKey')}
          </button>
        ) : null}
        {settings.malojaPasswordSource === 'settings' ? (
          <button
            type="button"
            onClick={() => void save({ malojaPassword: null })}
            disabled={isSaving}
            className="btn btn-outline"
          >
            <IconKey />
            {t('weeklySettings.removeMalojaPassword')}
          </button>
        ) : null}
      </div>
    </form>
  )
}

export function Settings() {
  const { t, language, setLanguage } = useLanguage()
  const { theme, setTheme } = useTheme()
  const selectedProvider = useArtistStore((state) => state.selectedProvider)
  const setSelectedProvider = useArtistStore((state) => state.setSelectedProvider)

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <SettingsSection
        icon={<IconMusic className="h-5 w-5" />}
        title={t('settings.providerTitle')}
        description={t('settings.providerDescription')}
      >
        <SettingRow label={t('nav.provider')} hint={t('settings.providerLocal')}>
          <SegmentedControl<MusicProvider>
            ariaLabel={t('nav.provider')}
            value={selectedProvider}
            onChange={setSelectedProvider}
            options={(['deezer', 'spotify'] as const).map((provider) => ({
              value: provider,
              label: (
                <>
                  <BrandIcon brand={provider} className="h-3.5 w-3.5" />
                  {t(`provider.${provider}`)}
                </>
              ),
            }))}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        icon={<IconDownload className="h-5 w-5" />}
        title={t('settings.deemixTitle')}
        description={t('settings.deemixDescription')}
      >
        <DeemixSettingsForm />
      </SettingsSection>

      <SettingsSection
        icon={<IconSync className="h-5 w-5" />}
        title={t('settings.discoveryTitle')}
        description={t('settings.discoveryDescription')}
      >
        <PlaylistWatchForm />
      </SettingsSection>

      <SettingsSection
        icon={<IconInbox className="h-5 w-5" />}
        title={t('settings.beetsTitle')}
        description={t('settings.beetsDescription')}
      >
        <BeetsSettingsForm />
      </SettingsSection>

      <SettingsSection
        icon={<IconLibrary className="h-5 w-5" />}
        title={t('settings.navidromeTitle')}
        description={t('settings.navidromeDescription')}
      >
        <NavidromeSettingsForm />
      </SettingsSection>

      <SettingsSection
        icon={<IconSparkles className="h-5 w-5" />}
        title={t('weeklySettings.title')}
        description={t('weeklySettings.description')}
      >
        <WeeklySettingsForm />
      </SettingsSection>

      <SettingsSection icon={<IconSun className="h-5 w-5" />} title={t('settings.appearanceTitle')}>
        <SettingRow label={t('settings.theme')}>
          <SegmentedControl<ThemeMode>
            ariaLabel={t('settings.theme')}
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: t('settings.themeLight') },
              { value: 'dark', label: t('settings.themeDark') },
            ]}
          />
        </SettingRow>
        <SettingRow label={t('settings.language')}>
          <SegmentedControl<SupportedLanguage>
            ariaLabel={t('settings.language')}
            value={language}
            onChange={setLanguage}
            options={[
              { value: 'de', label: t('language.switchToGerman') },
              { value: 'en', label: t('language.switchToEnglish') },
            ]}
          />
        </SettingRow>
      </SettingsSection>
    </section>
  )
}
