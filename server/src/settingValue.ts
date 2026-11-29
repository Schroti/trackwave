import { getSetting } from './db/syncStore.js'

export type SettingSource = 'settings' | 'env' | 'none'

export interface ResolvedSetting {
  value: string
  source: SettingSource
}

// Values saved in the settings page win over the environment variable of the same setting.
export function resolveSetting(key: string, envValue: string | undefined): ResolvedSetting {
  const stored = getSetting(key)?.trim()

  if (stored) {
    return { value: stored, source: 'settings' }
  }

  const fromEnv = (envValue ?? '').trim()
  return fromEnv ? { value: fromEnv, source: 'env' } : { value: '', source: 'none' }
}
