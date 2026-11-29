import { Router } from 'express'
import { getLibraryAlbums, isNavidromeConfigured } from '../navidrome/client.js'

const router = Router()

// The whole album list, matched against releases in the browser (it stays small enough).
router.get('/albums', async (_req, res) => {
  if (!isNavidromeConfigured()) {
    res.json({ configured: false, albums: [] })
    return
  }

  try {
    res.json({ configured: true, albums: await getLibraryAlbums() })
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Navidrome is not reachable.' })
  }
})

export default router
