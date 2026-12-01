import { Router } from 'express'
import { fetchDeezerTrackPreviewUrl } from '../deezer/client.js'
import { addRecommendationBan, getRecommendationBans, removeRecommendationBan } from '../db/syncStore.js'
import { isDeezerPlaylistEnabled } from '../weekly/settings.js'
import { getCurrentWeeklyPlaylist, getWeeklyStatus, runWeeklyGeneration } from '../weekly/service.js'

const router = Router()

function getWeeklyResponse() {
  const playlist = getCurrentWeeklyPlaylist()

  return {
    status: getWeeklyStatus(),
    deezerPlaylistEnabled: isDeezerPlaylistEnabled(),
    playlist: playlist
      ? {
          ...playlist,
          deezerUrl: playlist.deezerPlaylistId ? `https://www.deezer.com/playlist/${playlist.deezerPlaylistId}` : null,
        }
      : null,
    bans: getRecommendationBans(),
  }
}

router.get('/', (_req, res) => {
  res.json(getWeeklyResponse())
})

// Makes a new playlist in the background; the page polls GET / until it's done.
router.post('/generate', (_req, res) => {
  if (!getWeeklyStatus().historyAvailable) {
    res.status(400).json({ message: 'Set up Maloja (or Navidrome) in the settings first.' })
    return
  }

  void runWeeklyGeneration()
  res.status(202).json(getWeeklyResponse())
})

// Preview links expire within minutes, so the player asks for a fresh one each time.
router.get('/tracks/:id/preview', async (req, res) => {
  const trackId = String(req.params.id)

  if (!/^\d+$/.test(trackId)) {
    res.status(400).json({ message: 'Invalid track id.' })
    return
  }

  try {
    const url = await fetchDeezerTrackPreviewUrl(trackId)

    if (!url) {
      res.status(404).json({ message: 'Deezer has no preview for this song.' })
      return
    }

    res.set('Cache-Control', 'no-store').redirect(302, url)
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Preview not available.' })
  }
})

// An artist that should never come up in the playlist again.
router.put('/bans/:artistId', (req, res) => {
  const artistId = String(req.params.artistId)
  const artistName = (req.body as { artistName?: unknown } | undefined)?.artistName

  if (typeof artistName !== 'string' || !artistName.trim()) {
    res.status(400).json({ message: 'artistName is required.' })
    return
  }

  addRecommendationBan('deezer', artistId, artistName.trim())
  res.json(getWeeklyResponse())
})

router.delete('/bans/:artistId', (req, res) => {
  removeRecommendationBan('deezer', String(req.params.artistId))
  res.json(getWeeklyResponse())
})

export default router
