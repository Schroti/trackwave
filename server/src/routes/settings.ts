import { Router } from 'express'
import { getBeetsSettings, getBeetsStatus, updateBeetsSettings } from '../beets/client.js'
import { getDeemixSettings, getDeemixState, updateDeemixSettings } from '../deemix/client.js'
import { getNavidromeSettings, getNavidromeStatus, updateNavidromeSettings } from '../navidrome/client.js'
import { kickImportWorker } from '../wanted/importWorker.js'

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

export default router
