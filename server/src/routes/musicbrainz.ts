import { Router } from 'express'
import { checkMusicbrainzStatus, type MusicbrainzEntity } from '../musicbrainz/client.js'

const router = Router()

function getRequestedEntity(value: unknown): MusicbrainzEntity | null {
  if (value === 'release' || value === 'artist') {
    return value
  }

  return null
}

router.get('/status', async (req, res) => {
  try {
    const url = String(req.query.url ?? '')
    const entity = getRequestedEntity(req.query.entity)

    if (!url || !entity) {
      res.status(400).json({ message: 'Missing or invalid url/entity parameter.' })
      return
    }

    const refresh = req.query.refresh === '1' || req.query.refresh === 'true'
    // A manual recheck is always waited for, so it goes first as well.
    const priority = req.query.priority === 'high' || refresh ? 'high' : 'normal'
    // Pages that were left (e.g. a dashboard full of cards) shouldn't keep the MusicBrainz queue busy.
    const controller = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort()
      }
    })

    const status = await checkMusicbrainzStatus(url, entity, { refresh, priority, signal: controller.signal })
    res.json(status)
  } catch (error) {
    res.status(502).json({
      message: error instanceof Error ? error.message : 'Failed to check MusicBrainz status.',
    })
  }
})

export default router
