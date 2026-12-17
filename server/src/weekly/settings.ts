// Settings of the weekly playlist: where the listening history comes from (Maloja), the optional
// Last.fm key for similarity data, and how the playlist is put together.

import { getSetting, setSetting } from '../db/syncStore.js'
import { resolveSetting, type SettingSource } from '../settingValue.js'

const MALOJA_URL_SETTING = 'weekly.malojaUrl'
const MALOJA_PASSWORD_SETTING = 'maloja.password'
const LASTFM_KEY_SETTING = 'weekly.lastfmApiKey'
const SIZE_SETTING = 'weekly.size'
const UNDERGROUND_SETTING = 'weekly.underground'
const DEEZER_PLAYLIST_SETTING = 'weekly.deezerPlaylist'

export const DEFAULT_SIZE = 30
export const MIN_SIZE = 10
export const MAX_SIZE = 60
export const DEFAULT_UNDERGROUND = 1
export const MAX_UNDERGROUND = 3

export interface WeeklySettings {
  malojaUrl: string
  malojaUrlSource: SettingSource
  // Maloja's admin password, only needed to merge singles into albums (write-only).
  malojaPasswordSet: boolean
  malojaPasswordSource: SettingSource
  lastfmKeySet: boolean
  lastfmKeySource: SettingSource
  size: number
  // 0 ignores how well known an artist is, higher values push big names further down.
  underground: number
  // Also keep the playlist as a private playlist in the Deezer account (needs the ARL).
  deezerPlaylist: boolean
}

export function getMalojaUrl(): string {
  return resolveSetting(MALOJA_URL_SETTING, process.env.MALOJA_URL).value.replace(/\/+$/, '')
}

export function getMalojaPassword(): string {
  return resolveSetting(MALOJA_PASSWORD_SETTING, process.env.MALOJA_PASSWORD).value
}

export function getLastfmApiKey(): string {
  return resolveSetting(LASTFM_KEY_SETTING, process.env.LASTFM_API_KEY).value
}

function readNumber(key: string, fallback: number, min: number, max: number): number {
  const value = Number(getSetting(key))
  return Number.isFinite(value) && getSetting(key) !== null ? Math.min(max, Math.max(min, value)) : fallback
}

export function getWeeklySize(): number {
  return Math.round(readNumber(SIZE_SETTING, DEFAULT_SIZE, MIN_SIZE, MAX_SIZE))
}

export function getUndergroundFactor(): number {
  return readNumber(UNDERGROUND_SETTING, DEFAULT_UNDERGROUND, 0, MAX_UNDERGROUND)
}

export function isDeezerPlaylistEnabled(): boolean {
  return getSetting(DEEZER_PLAYLIST_SETTING) === 'true'
}

// The Last.fm key is write-only: only whether one is stored is returned.
export function getWeeklySettings(): WeeklySettings {
  const maloja = resolveSetting(MALOJA_URL_SETTING, process.env.MALOJA_URL)
  const lastfm = resolveSetting(LASTFM_KEY_SETTING, process.env.LASTFM_API_KEY)
  const malojaPassword = resolveSetting(MALOJA_PASSWORD_SETTING, process.env.MALOJA_PASSWORD)

  return {
    malojaUrl: maloja.value.replace(/\/+$/, ''),
    malojaUrlSource: maloja.source,
    malojaPasswordSet: Boolean(malojaPassword.value),
    malojaPasswordSource: malojaPassword.source,
    lastfmKeySet: Boolean(lastfm.value),
    lastfmKeySource: lastfm.source,
    size: getWeeklySize(),
    underground: getUndergroundFactor(),
    deezerPlaylist: isDeezerPlaylistEnabled(),
  }
}

export interface WeeklySettingsUpdate {
  malojaUrl?: string | null
  malojaPassword?: string | null
  lastfmApiKey?: string | null
  size?: number
  underground?: number
  deezerPlaylist?: boolean
}

// undefined keeps a value, null (or an empty string) removes the saved value again.
export function updateWeeklySettings(update: WeeklySettingsUpdate): void {
  if (update.malojaUrl !== undefined) {
    setSetting(MALOJA_URL_SETTING, update.malojaUrl?.trim() || null)
  }

  if (update.malojaPassword !== undefined) {
    setSetting(MALOJA_PASSWORD_SETTING, update.malojaPassword || null)
  }

  if (update.lastfmApiKey !== undefined) {
    setSetting(LASTFM_KEY_SETTING, update.lastfmApiKey?.trim() || null)
  }

  if (update.size !== undefined) {
    setSetting(SIZE_SETTING, String(Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, update.size)))))
  }

  if (update.underground !== undefined) {
    setSetting(UNDERGROUND_SETTING, String(Math.min(MAX_UNDERGROUND, Math.max(0, update.underground))))
  }

  if (update.deezerPlaylist !== undefined) {
    setSetting(DEEZER_PLAYLIST_SETTING, update.deezerPlaylist ? 'true' : null)
  }
}
