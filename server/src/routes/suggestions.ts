import { Router } from 'express'
import { addFollowSuggestionIgnore, getFollowSuggestionIgnores, removeFollowSuggestionIgnore } from '../db/syncStore.js'
import { getFollowSuggestions } from '../suggestions/service.js'
import { artistKey } from '../weekly/textMatch.js'

const router = Router()

router.get('/', async (_req, res) => {
  try {
    res.json(await getFollowSuggestions())
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Could not load suggestions.' })
  }
})

// Ignored artists are stored by name, like the suggestions themselves.
router.post('/ignores', (req, res) => {
  const name = (req.body as { name?: unknown } | undefined)?.name

  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ message: 'name is required.' })
    return
  }

  addFollowSuggestionIgnore(artistKey(name.trim()), name.trim())
  res.json({ ignored: getFollowSuggestionIgnores() })
})

router.delete('/ignores/:key', (req, res) => {
  removeFollowSuggestionIgnore(String(req.params.key))
  res.json({ ignored: getFollowSuggestionIgnores() })
})

export default router
