import { Router } from 'express'
import {
  applyMalojaAlbumMerges,
  applyMalojaFixes,
  getCleanupAnalysis,
  removeDuplicateSingle,
} from '../library/cleanup.js'
import { getLibraryAlbums, getLibrarySongs, isNavidromeConfigured, isSingleAlbum } from '../navidrome/client.js'

const router = Router()

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

// The whole album list, matched against releases in the browser (it stays small enough). Songs
// come as [title, artist, albumId] and only from albums and EPs, so singles that are also on an
// album count as in the library.
router.get('/albums', async (_req, res) => {
  if (!isNavidromeConfigured()) {
    res.json({ configured: false, albums: [], songs: [] })
    return
  }

  try {
    const albums = await getLibraryAlbums()
    const nonSingleIds = new Set(albums.filter((album) => !isSingleAlbum(album)).map((album) => album.id))
    // Songs are a nice-to-have: without them only whole releases are matched.
    const songs = await getLibrarySongs().catch(() => [])

    res.json({
      configured: true,
      albums,
      songs: songs.filter((song) => nonSingleIds.has(song.albumId)).map((song) => [song.title, song.artist, song.albumId]),
    })
  } catch (error) {
    res.status(502).json({ message: errorMessage(error, 'Navidrome is not reachable.') })
  }
})

router.get('/cleanup', async (req, res) => {
  try {
    res.json(await getCleanupAnalysis(req.query.refresh === '1'))
  } catch (error) {
    res.status(502).json({ message: errorMessage(error, 'Could not read the library.') })
  }
})

function readKeys(body: unknown): string[] | null {
  const keys = (body as { keys?: unknown } | undefined)?.keys

  if (keys === undefined) {
    return []
  }

  return Array.isArray(keys) && keys.every((key) => typeof key === 'string') ? keys : null
}

// body.keys: what to apply; empty or missing applies all of them.
for (const [path, apply] of [
  ['/cleanup/maloja', applyMalojaFixes],
  ['/cleanup/maloja-albums', applyMalojaAlbumMerges],
] as const) {
  router.post(path, async (req, res) => {
    const keys = readKeys(req.body)

    if (!keys) {
      res.status(400).json({ message: 'keys must be a list of strings.' })
      return
    }

    try {
      const result = await apply(keys)
      res.json({ ...result, analysis: await getCleanupAnalysis() })
    } catch (error) {
      res.status(502).json({ message: errorMessage(error, 'Maloja could not be updated.') })
    }
  })
}

router.delete('/cleanup/singles/:albumId', async (req, res) => {
  try {
    await removeDuplicateSingle(req.params.albumId)
    res.json(await getCleanupAnalysis())
  } catch (error) {
    res.status(502).json({ message: errorMessage(error, 'The single could not be removed.') })
  }
})

export default router
