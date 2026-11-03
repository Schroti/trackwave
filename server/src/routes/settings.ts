import { Router } from 'express'
import { getDeemixSettings, getDeemixState, updateDeemixSettings } from '../deemix/client.js'

const router = Router()

function isValidDeemixUrl(value: string): boolean {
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

    if (url && !isValidDeemixUrl(url)) {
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

export default router
