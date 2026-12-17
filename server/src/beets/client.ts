// Talks to the small import API that runs inside the beets container
// (deploy/beets/trackwave-import-api.py), so Trackwave can import downloads without docker exec.

import path from 'node:path'
import { setSetting } from '../db/syncStore.js'
import { resolveSetting, type SettingSource } from '../settingValue.js'

const URL_SETTING = 'beets.url'
const DEEMIX_DIR_SETTING = 'beets.deemixDir'
const STATUS_TIMEOUT_MS = 5_000
// beets fetches artwork, lyrics and ReplayGain per track, so a large album can take a while.
const IMPORT_TIMEOUT_MS = 35 * 60 * 1000

export interface BeetsSettings {
  url: string
  urlSource: SettingSource
  // Where beets sees deemix's download folder; empty means both containers use the same path.
  deemixDir: string
  deemixDirSource: SettingSource
}

export interface BeetsConnectionStatus {
  configured: boolean
  reachable: boolean
  busy?: boolean
  error?: string
}

export interface BeetsImportResult {
  imported: boolean
  exitCode: number | null
  remainingFiles: number
  output: string
}

// The folder is gone or empty, e.g. because it was imported by hand in the meantime.
export class BeetsPathNotFoundError extends Error {}

export function getBeetsSettings(): BeetsSettings {
  const url = resolveSetting(URL_SETTING, process.env.BEETS_IMPORT_URL)
  const deemixDir = resolveSetting(DEEMIX_DIR_SETTING, process.env.BEETS_DEEMIX_DIR)

  return {
    url: url.value.replace(/\/+$/, ''),
    urlSource: url.source,
    deemixDir: deemixDir.value.replace(/\/+$/, ''),
    deemixDirSource: deemixDir.source,
  }
}

// undefined keeps a value, null (or an empty string) removes the saved value again.
export function updateBeetsSettings(update: { url?: string | null; deemixDir?: string | null }): void {
  if (update.url !== undefined) {
    setSetting(URL_SETTING, update.url?.trim() || null)
  }

  if (update.deemixDir !== undefined) {
    setSetting(DEEMIX_DIR_SETTING, update.deemixDir?.trim() || null)
  }
}

export function isBeetsConfigured(): boolean {
  return Boolean(getBeetsSettings().url)
}

// Translates a folder from deemix's mounts to beets' mounts; null if it isn't below deemix's root.
export function toBeetsPath(deemixAlbumPath: string, deemixRoot: string): string | null {
  const relative = path.posix.relative(deemixRoot, deemixAlbumPath)

  if (!relative || relative.startsWith('..') || path.posix.isAbsolute(relative)) {
    return null
  }

  return path.posix.join(getBeetsSettings().deemixDir || deemixRoot, relative)
}

export async function getBeetsStatus(): Promise<BeetsConnectionStatus> {
  const { url } = getBeetsSettings()

  if (!url) {
    return { configured: false, reachable: false }
  }

  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) })

    if (!response.ok) {
      throw new Error(`beets import API error ${response.status}`)
    }

    const body = (await response.json()) as { busy?: boolean }
    return { configured: true, reachable: true, busy: Boolean(body.busy) }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown beets error'
    return { configured: true, reachable: false, error: message }
  }
}

export async function importIntoBeets(importPath: string, mbid: string): Promise<BeetsImportResult> {
  const { url } = getBeetsSettings()

  if (!url) {
    throw new Error('The beets import API is not configured (set its URL in the settings).')
  }

  const response = await fetch(`${url}/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: importPath, mbid }),
    signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
  })
  const body = (await response.json().catch(() => ({}))) as Partial<BeetsImportResult> & { error?: string }

  if (response.status === 404 && body.error) {
    throw new BeetsPathNotFoundError(body.error)
  }

  if (!response.ok) {
    throw new Error(body.error ?? `beets import API error ${response.status}`)
  }

  return {
    imported: Boolean(body.imported),
    exitCode: body.exitCode ?? null,
    remainingFiles: Number(body.remainingFiles ?? 0),
    output: String(body.output ?? ''),
  }
}

// Deletes one album (files included) through the import API; refused unless the id matches exactly one.
export async function removeFromBeets(mbid: string): Promise<void> {
  const { url } = getBeetsSettings()

  if (!url) {
    throw new Error('The beets import API is not configured (set its URL in the settings).')
  }

  const response = await fetch(`${url}/remove`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mbid }),
    signal: AbortSignal.timeout(STATUS_TIMEOUT_MS * 30),
  })
  const body = (await response.json().catch(() => ({}))) as { removed?: boolean; albums?: string[]; error?: string }

  if (response.status === 404 && !body.albums) {
    throw new Error('The beets import API is too old to remove albums: update trackwave-import-api.py on the server.')
  }

  if (response.status === 409) {
    throw new Error(
      body.albums?.length ? `beets has ${body.albums.length} albums with this MusicBrainz id.` : 'beets has no album with this MusicBrainz id.',
    )
  }

  if (!response.ok || !body.removed) {
    throw new Error(body.error ?? `beets import API error ${response.status}`)
  }
}
