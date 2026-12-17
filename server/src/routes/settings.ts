import { Router } from 'express'
import { getBeetsSettings, getBeetsStatus, updateBeetsSettings } from '../beets/client.js'
import { getDeemixSettings, getDeemixState, getDeemixUserPlaylists, updateDeemixSettings } from '../deemix/client.js'
import {
  getPlaylistWatchStatus,
  runPlaylistCheck,
  setRemoveAfterDownload,
  setWatchedPlaylist,
} from '../discovery/playlistWatcher.js'
import { getNavidromeSettings, getNavidromeStatus, updateNavidromeSettings } from '../navidrome/client.js'
import { verifyDeezerGwLogin } from '../deezer/gwClient.js'
import { forgetMalojaSession, getMalojaStatus, verifyMalojaPassword } from '../maloja/client.js'
import { forgetCleanupAnalysis } from '../library/cleanup.js'
import { kickImportWorker } from '../wanted/importWorker.js'
import { resyncDeezerPlaylist } from '../weekly/service.js'
import { getWeeklySettings, updateWeeklySettings, type WeeklySettingsUpdate } from '../weekly/settings.js'

const router = Router()

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

// The ARL is write-only: responses only say whether one is stored and how it ends.
router.get('/deemix', (_req, res) => {
  res.json(getDeemixSettings())
})

router.put('/deemix', async (req, res) => {
  const body = (req.body ?? {}) as { url?: unknown; arl?: unknown }
  const update: { url?: string | null; arl?: string | null } = {}

  if (body.url !== undefined) {
    if (body.url !== null && typeof body.url !== 'string') {
      res.status(400).json({ message: 'url must be a string or null.' })
      return
    }

    const url = body.url?.trim() ?? ''

    if (url && !isValidHttpUrl(url)) {
      res.status(400).json({ message: 'The deemix URL must start with http:// or https://.' })
      return
    }

    update.url = url || null
  }

  if (body.arl !== undefined) {
    if (body.arl !== null && typeof body.arl !== 'string') {
      res.status(400).json({ message: 'arl must be a string or null.' })
      return
    }

    update.arl = body.arl?.trim() || null
  }

  updateDeemixSettings(update)
  const { connection } = await getDeemixState()

  res.json({ settings: getDeemixSettings(), connection })
})

router.get('/deemix/status', async (_req, res) => {
  const { connection } = await getDeemixState()
  res.json(connection)
})

router.get('/beets', (_req, res) => {
  res.json(getBeetsSettings())
})

router.put('/beets', async (req, res) => {
  const body = (req.body ?? {}) as { url?: unknown; deemixDir?: unknown }
  const update: { url?: string | null; deemixDir?: string | null } = {}

  for (const key of ['url', 'deemixDir'] as const) {
    const value = body[key]

    if (value === undefined) {
      continue
    }

    if (value !== null && typeof value !== 'string') {
      res.status(400).json({ message: `${key} must be a string or null.` })
      return
    }

    update[key] = value?.trim() || null
  }

  if (update.url && !isValidHttpUrl(update.url)) {
    res.status(400).json({ message: 'The beets import URL must start with http:// or https://.' })
    return
  }

  if (update.deemixDir && !update.deemixDir.startsWith('/')) {
    res.status(400).json({ message: 'The deemix folder in beets must be an absolute path.' })
    return
  }

  updateBeetsSettings(update)
  kickImportWorker()

  res.json({ settings: getBeetsSettings(), connection: await getBeetsStatus() })
})

router.get('/beets/status', async (_req, res) => {
  res.json(await getBeetsStatus())
})

router.get('/navidrome', (_req, res) => {
  res.json(getNavidromeSettings())
})

router.put('/navidrome', async (req, res) => {
  const body = (req.body ?? {}) as { url?: unknown; user?: unknown; password?: unknown }
  const update: { url?: string | null; user?: string | null; password?: string | null } = {}

  for (const key of ['url', 'user', 'password'] as const) {
    const value = body[key]

    if (value === undefined) {
      continue
    }

    if (value !== null && typeof value !== 'string') {
      res.status(400).json({ message: `${key} must be a string or null.` })
      return
    }

    update[key] = value
  }

  if (update.url && !isValidHttpUrl(update.url.trim())) {
    res.status(400).json({ message: 'The Navidrome URL must start with http:// or https://.' })
    return
  }

  updateNavidromeSettings(update)
  res.json({ settings: getNavidromeSettings(), connection: await getNavidromeStatus() })
})

router.get('/navidrome/status', async (_req, res) => {
  res.json(await getNavidromeStatus())
})

router.get('/discovery', (_req, res) => {
  res.json(getPlaylistWatchStatus())
})

// The playlists of the Deezer account deemix is logged in with, to pick the one to watch.
router.get('/discovery/playlists', async (_req, res) => {
  try {
    res.json({ playlists: await getDeemixUserPlaylists() })
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Could not load the playlists.' })
  }
})

router.put('/discovery', async (req, res) => {
  const body = (req.body ?? {}) as { playlistId?: unknown; includeExisting?: unknown }

  if (body.playlistId !== null && (typeof body.playlistId !== 'string' || !/^\d+$/.test(body.playlistId))) {
    res.status(400).json({ message: 'playlistId must be a Deezer playlist id or null.' })
    return
  }

  try {
    await setWatchedPlaylist(body.playlistId, body.includeExisting === true)
    res.json(getPlaylistWatchStatus())
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Could not read the playlist.' })
  }
})

router.put('/discovery/remove-after-download', async (req, res) => {
  const { enabled } = (req.body ?? {}) as { enabled?: unknown }

  if (typeof enabled !== 'boolean') {
    res.status(400).json({ message: 'enabled must be true or false.' })
    return
  }

  try {
    await setRemoveAfterDownload(enabled)
    res.json(getPlaylistWatchStatus())
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Could not log in to Deezer.' })
  }
})

router.post('/discovery/check', async (_req, res) => {
  await runPlaylistCheck()
  res.json(getPlaylistWatchStatus())
})

// The Last.fm key is write-only, like the other secrets.
router.get('/weekly', async (_req, res) => {
  res.json({ settings: getWeeklySettings(), maloja: await getMalojaStatus() })
})

router.put('/weekly', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const update: WeeklySettingsUpdate = {}

  for (const key of ['malojaUrl', 'malojaPassword', 'lastfmApiKey'] as const) {
    const value = body[key]

    if (value === undefined) {
      continue
    }

    if (value !== null && typeof value !== 'string') {
      res.status(400).json({ message: `${key} must be a string or null.` })
      return
    }

    update[key] = value
  }

  if (update.malojaUrl && !isValidHttpUrl(update.malojaUrl.trim())) {
    res.status(400).json({ message: 'The Maloja URL must start with http:// or https://.' })
    return
  }

  for (const key of ['size', 'underground'] as const) {
    const value = body[key]

    if (value === undefined) {
      continue
    }

    if (typeof value !== 'number' || !Number.isFinite(value)) {
      res.status(400).json({ message: `${key} must be a number.` })
      return
    }

    update[key] = value
  }

  if (body.deezerPlaylist !== undefined) {
    if (typeof body.deezerPlaylist !== 'boolean') {
      res.status(400).json({ message: 'deezerPlaylist must be true or false.' })
      return
    }

    // Turning it on checks the ARL right away, so a problem shows up here and not next Monday.
    if (body.deezerPlaylist && !getWeeklySettings().deezerPlaylist) {
      try {
        await verifyDeezerGwLogin()
      } catch (error) {
        res.status(502).json({ message: error instanceof Error ? error.message : 'Could not log in to Deezer.' })
        return
      }
    }

    update.deezerPlaylist = body.deezerPlaylist
  }

  // A new password is only stored once Maloja accepts it.
  if (update.malojaPassword) {
    const url = update.malojaUrl !== undefined ? (update.malojaUrl?.trim() ?? '') : getWeeklySettings().malojaUrl

    if (!url) {
      res.status(400).json({ message: 'Set the Maloja URL before the password.' })
      return
    }

    try {
      await verifyMalojaPassword(url, update.malojaPassword)
    } catch (error) {
      res.status(400).json({ message: error instanceof Error ? error.message : 'Maloja login failed.' })
      return
    }
  }

  updateWeeklySettings(update)

  if (update.malojaUrl !== undefined || update.malojaPassword !== undefined) {
    // Keeps the session verifyMalojaPassword just opened, unless the URL changed without a password.
    if (!update.malojaPassword) {
      forgetMalojaSession()
    }

    forgetCleanupAnalysis()
  }

  if (update.deezerPlaylist) {
    void resyncDeezerPlaylist()
  }

  res.json({ settings: getWeeklySettings(), maloja: await getMalojaStatus() })
})

export default router
