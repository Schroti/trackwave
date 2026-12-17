import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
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
  IconChevronDown,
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

function DeemixSettingsForm({ onState }: { onState: (state: ServiceState) => void }) {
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

  useEffect(() => {
    onState(result && !result.ok && !connection ? 'error' : connectionState(connection))
  }, [connection, result, onState])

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

function BeetsSettingsForm({ onState }: { onState: (state: ServiceState) => void }) {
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

  useEffect(() => {
    onState(result && !result.ok && !connection ? 'error' : connectionState(connection))
  }, [connection, result, onState])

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

function NavidromeSettingsForm({ onState }: { onState: (state: ServiceState) => void }) {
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

  useEffect(() => {
    onState(result && !result.ok && !connection ? 'error' : connectionState(connection))
  }, [connection, result, onState])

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

  const version = status.version ? ` (${status.version})` : ''
  const [dotClass, text, title] = !status.configured
    ? ['bg-slate-400', t('weeklySettings.malojaNotConfigured'), status.error]
    : !status.reachable
      ? ['bg-red-500', t('weeklySettings.malojaUnreachable'), status.error]
      : status.login === 'missing'
        ? ['bg-amber-500', `${t('weeklySettings.malojaConnected')}${version} · ${t('weeklySettings.malojaNoPassword')}`, undefined]
        : status.login === 'rejected' || status.login === 'failed'
          ? ['bg-red-500', `${t('weeklySettings.malojaConnected')}${version} · ${t('weeklySettings.malojaPasswordRejected')}`, status.loginError]
          : ['bg-emerald-500', `${t('weeklySettings.malojaConnected')}${version} · ${t('weeklySettings.malojaCanEdit')}`, undefined]

  return <StatusPill dotClass={dotClass} text={text} live={status.reachable} title={title} />
}

// Reachable but without a working password, Maloja can be read but not edited.
function malojaState(status: WeeklySettingsResponse['maloja'] | null): ServiceState {
  const state = connectionState(status)

  if (state !== 'ok' || !status) {
    return state
  }

  return status.login === 'missing' ? 'warn' : status.login === 'rejected' || status.login === 'failed' ? 'error' : 'ok'
}

type WeeklySettingsUpdate = Parameters<typeof saveWeeklySettings>[0]

// Maloja, Last.fm and the weekly mix options share one settings endpoint; the page loads it once
// and hands it to the three forms.
function useWeeklySettings() {
  const { t } = useLanguage()
  const [data, setData] = useState<WeeklySettingsResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    fetchWeeklySettings()
      .then((response) => active && setData(response))
      .catch((error: unknown) => active && setLoadError(error instanceof Error ? error.message : ''))

    return () => {
      active = false
    }
  }, [])

  // Saves and returns a message for the form that saved.
  const save = async (update: WeeklySettingsUpdate): Promise<{ ok: boolean; message: string }> => {
    try {
      setData(await saveWeeklySettings(update))
      return { ok: true, message: t('settings.saved') }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : t('errors.generic') }
    }
  }

  const test = async (): Promise<{ ok: boolean; message: string } | null> => {
    try {
      const response = await fetchWeeklySettings()
      setData((current) => (current ? { ...current, maloja: response.maloja } : response))
      return null
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : t('errors.generic') }
    }
  }

  return { data, loadError, save, test }
}

type WeeklySettingsState = ReturnType<typeof useWeeklySettings>

function WeeklyLoading({ state }: { state: WeeklySettingsState }) {
  const { t } = useLanguage()

  return state.loadError !== null ? (
    <Notice tone="error">{state.loadError || t('errors.generic')}</Notice>
  ) : (
    <div className="flex items-center gap-2 text-sm text-muted">
      <Spinner />
    </div>
  )
}

function SaveButton({ isSaving }: { isSaving: boolean }) {
  const { t } = useLanguage()

  return (
    <button type="submit" disabled={isSaving} className="btn btn-primary">
      {isSaving ? <Spinner className="h-3.5 w-3.5" /> : null}
      {isSaving ? t('settings.saving') : t('settings.save')}
    </button>
  )
}

function useSaving(state: WeeklySettingsState) {
  const [isSaving, setIsSaving] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  const save = async (update: WeeklySettingsUpdate, after?: () => void) => {
    setIsSaving(true)
    setResult(null)
    const outcome = await state.save(update)
    setResult(outcome)
    setIsSaving(false)

    if (outcome.ok) {
      after?.()
    }
  }

  return { isSaving, result, setResult, save }
}

function MalojaSettingsForm({ state }: { state: WeeklySettingsState }) {
  const { t } = useLanguage()
  const { data } = state
  const [malojaUrl, setMalojaUrl] = useState<string | null>(null)
  const [malojaPassword, setMalojaPassword] = useState('')
  const [isTesting, setIsTesting] = useState(false)
  const { isSaving, result, setResult, save } = useSaving(state)

  if (!data) {
    return <WeeklyLoading state={state} />
  }

  const { settings } = data
  // null: not edited yet, so it follows the stored value.
  const urlValue = malojaUrl ?? settings.malojaUrl

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    // Only send what changed, so values from the environment aren't copied into the settings.
    const update: WeeklySettingsUpdate = {}

    if (urlValue.trim() !== settings.malojaUrl) {
      update.malojaUrl = urlValue.trim() || null
    }

    if (malojaPassword) {
      update.malojaPassword = malojaPassword
    }

    void save(update, () => {
      setMalojaUrl(null)
      setMalojaPassword('')
    })
  }

  const handleTest = async () => {
    setIsTesting(true)
    setResult(await state.test())
    setIsTesting(false)
  }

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
          {settings.malojaUrlSource === 'env' && urlValue === settings.malojaUrl ? <EnvBadge variable="MALOJA_URL" /> : null}
        </span>
        <input
          type="url"
          value={urlValue}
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

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <SaveButton isSaving={isSaving} />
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

function LastfmSettingsForm({ state }: { state: WeeklySettingsState }) {
  const { t } = useLanguage()
  const { data } = state
  const [lastfmKey, setLastfmKey] = useState('')
  const { isSaving, result, save } = useSaving(state)

  if (!data) {
    return <WeeklyLoading state={state} />
  }

  const { settings } = data

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()

    if (lastfmKey.trim()) {
      void save({ lastfmApiKey: lastfmKey.trim() }, () => setLastfmKey(''))
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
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

      {result ? <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <SaveButton isSaving={isSaving} />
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
      </div>
    </form>
  )
}

function WeeklyMixForm({ state }: { state: WeeklySettingsState }) {
  const { t } = useLanguage()
  const { data } = state
  const [size, setSize] = useState<number | null>(null)
  const [underground, setUnderground] = useState<number | null>(null)
  const { isSaving, result, save } = useSaving(state)

  if (!data) {
    return <WeeklyLoading state={state} />
  }

  const { settings } = data
  const sizeValue = size ?? settings.size
  const undergroundValue = underground ?? settings.underground

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const update: WeeklySettingsUpdate = {}

    if (sizeValue !== settings.size) {
      update.size = sizeValue
    }

    if (undergroundValue !== settings.underground) {
      update.underground = undergroundValue
    }

    void save(update, () => {
      setSize(null)
      setUnderground(null)
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {!data.maloja.configured ? <Notice tone="info">{t('settings.weeklyNeedsHistory')}</Notice> : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block space-y-2">
          <span className="flex items-center justify-between gap-2 text-sm font-semibold text-fg">
            {t('weeklySettings.size')}
            <span className="font-mono text-muted">{sizeValue}</span>
          </span>
          <input
            type="range"
            min={10}
            max={60}
            step={5}
            value={sizeValue}
            onChange={(event) => setSize(Number(event.target.value))}
            className="w-full accent-accent"
          />
        </label>

        <label className="block space-y-2">
          <span className="flex items-center justify-between gap-2 text-sm font-semibold text-fg">
            {t('weeklySettings.underground')}
            <span className="font-mono text-muted">{undergroundValue.toFixed(1)}</span>
          </span>
          <input
            type="range"
            min={0}
            max={3}
            step={0.5}
            value={undergroundValue}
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
        <SaveButton isSaving={isSaving} />
      </div>
    </form>
  )
}

const serviceIds = ['deemix', 'beets', 'navidrome', 'maloja', 'lastfm'] as const
type ServiceId = (typeof serviceIds)[number]

// Connected, working with limits, set up but failing, not set up (or optional and unused), or
// still being checked.
type ServiceState = 'ok' | 'warn' | 'error' | 'off' | 'loading'

function connectionState(status: { configured: boolean; reachable: boolean; loggedIn?: boolean } | null): ServiceState {
  if (!status) {
    return 'loading'
  }

  if (!status.configured) {
    return 'off'
  }

  return status.reachable && status.loggedIn !== false ? 'ok' : 'error'
}

const serviceStateDots: Record<ServiceState, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  error: 'bg-red-500',
  off: 'bg-slate-400',
  loading: 'bg-slate-300 dark:bg-slate-600 animate-pulse',
}

function ServiceStateLabel({ state }: { state: ServiceState }) {
  const { t } = useLanguage()

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
      <span className={`h-2 w-2 shrink-0 rounded-full ${serviceStateDots[state]}`} aria-hidden="true" />
      {t(`settings.service.${state}`)}
    </span>
  )
}

interface ServiceSectionProps {
  id: ServiceId
  icon: ReactNode
  title: string
  description: string
  state: ServiceState
  open: boolean
  onToggle: (open: boolean) => void
  children: ReactNode
}

// A connected service as a card that folds away once it works.
function ServiceSection({ id, icon, title, description, state, open, onToggle, children }: ServiceSectionProps) {
  return (
    <details
      id={`service-${id}`}
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
      className="card group scroll-mt-24"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-fg">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base font-semibold text-fg">{title}</span>
          <span className="block truncate text-xs text-muted group-open:whitespace-normal">{description}</span>
        </span>
        <ServiceStateLabel state={state} />
        <IconChevronDown className="h-4 w-4 shrink-0 text-subtle transition group-open:rotate-180" />
      </summary>
      <div className="space-y-5 border-t border-line p-5 sm:p-6">{children}</div>
    </details>
  )
}

function GroupHeading({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="pt-2">
      <h2 className="font-display text-xl font-semibold text-fg">{title}</h2>
      <p className="text-sm text-muted">{hint}</p>
    </div>
  )
}

export function Settings() {
  const { t, language, setLanguage } = useLanguage()
  const { theme, setTheme } = useTheme()
  const selectedProvider = useArtistStore((state) => state.selectedProvider)
  const setSelectedProvider = useArtistStore((state) => state.setSelectedProvider)
  const weekly = useWeeklySettings()
  const [states, setStates] = useState<Record<'deemix' | 'beets' | 'navidrome', ServiceState>>({
    deemix: 'loading',
    beets: 'loading',
    navidrome: 'loading',
  })
  // Sections the user opened or closed; the rest are open only while something is wrong. A link
  // like /settings#service-maloja opens that one.
  const [toggled, setToggled] = useState<Partial<Record<ServiceId, boolean>>>(() => {
    const id = window.location.hash.replace('#service-', '')
    return (serviceIds as readonly string[]).includes(id) ? { [id]: true } : {}
  })

  useEffect(() => {
    const element = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null
    element?.scrollIntoView({ block: 'start' })
  }, [])

  const reportState = useCallback(
    (id: 'deemix' | 'beets' | 'navidrome') => (state: ServiceState) =>
      setStates((current) => (current[id] === state ? current : { ...current, [id]: state })),
    [],
  )
  const onDeemixState = useMemo(() => reportState('deemix'), [reportState])
  const onBeetsState = useMemo(() => reportState('beets'), [reportState])
  const onNavidromeState = useMemo(() => reportState('navidrome'), [reportState])

  const serviceStates: Record<ServiceId, ServiceState> = {
    ...states,
    maloja: weekly.loadError !== null ? 'error' : malojaState(weekly.data?.maloja ?? null),
    lastfm: !weekly.data ? 'loading' : weekly.data.settings.lastfmKeySet ? 'ok' : 'off',
  }

  const isOpen = (id: ServiceId) =>
    toggled[id] ?? (serviceStates[id] === 'error' || serviceStates[id] === 'warn')
  const setOpen = (id: ServiceId) => (open: boolean) =>
    setToggled((current) => (current[id] === open ? current : { ...current, [id]: open }))

  const services: Array<{ id: ServiceId; icon: ReactNode; title: string; description: string; form: ReactNode }> = [
    {
      id: 'deemix',
      icon: <IconDownload className="h-5 w-5" />,
      title: t('settings.deemixTitle'),
      description: t('settings.deemixDescription'),
      form: <DeemixSettingsForm onState={onDeemixState} />,
    },
    {
      id: 'beets',
      icon: <IconInbox className="h-5 w-5" />,
      title: t('settings.beetsTitle'),
      description: t('settings.beetsDescription'),
      form: <BeetsSettingsForm onState={onBeetsState} />,
    },
    {
      id: 'navidrome',
      icon: <IconLibrary className="h-5 w-5" />,
      title: t('settings.navidromeTitle'),
      description: t('settings.navidromeDescription'),
      form: <NavidromeSettingsForm onState={onNavidromeState} />,
    },
    {
      id: 'maloja',
      icon: <IconSync className="h-5 w-5" />,
      title: t('settings.malojaTitle'),
      description: t('settings.malojaDescription'),
      form: <MalojaSettingsForm state={weekly} />,
    },
    {
      id: 'lastfm',
      icon: <IconKey className="h-5 w-5" />,
      title: t('settings.lastfmTitle'),
      description: t('settings.lastfmDescription'),
      form: <LastfmSettingsForm state={weekly} />,
    },
  ]

  const jumpTo = (id: ServiceId) => {
    setOpen(id)(true)
    document.getElementById(`service-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <GroupHeading title={t('settings.servicesTitle')} hint={t('settings.servicesHint')} />

      <div className="flex flex-wrap gap-2">
        {services.map((service) => (
          <button
            key={service.id}
            type="button"
            onClick={() => jumpTo(service.id)}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg transition hover:bg-hover"
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${serviceStateDots[serviceStates[service.id]]}`} aria-hidden="true" />
            {service.title}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {services.map((service) => (
          <ServiceSection
            key={service.id}
            id={service.id}
            icon={service.icon}
            title={service.title}
            description={service.description}
            state={serviceStates[service.id]}
            open={isOpen(service.id)}
            onToggle={setOpen(service.id)}
          >
            {service.form}
          </ServiceSection>
        ))}
      </div>

      <GroupHeading title={t('settings.featuresTitle')} hint={t('settings.featuresHint')} />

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
        icon={<IconSync className="h-5 w-5" />}
        title={t('settings.discoveryTitle')}
        description={t('settings.discoveryDescription')}
      >
        <PlaylistWatchForm />
      </SettingsSection>

      <SettingsSection
        icon={<IconSparkles className="h-5 w-5" />}
        title={t('weeklySettings.title')}
        description={t('weeklySettings.description')}
      >
        <WeeklyMixForm state={weekly} />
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
