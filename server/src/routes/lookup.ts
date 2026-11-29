// Finds Deezer releases for a pasted link or a song search, so a release can go onto the download
// list without following its artist first.

import { Router } from 'express'
import {
  fetchDeezerPlaylistTracks,
  fetchDeezerRelease,
  fetchDeezerTrack,
  searchDeezerTracks,
  type DeezerTrackRef,
} from '../deezer/client.js'
import type { Release } from '../types.js'

const router = Router()

const SEARCH_TRACK_LIMIT = 25
const MAX_SEARCH_RELEASES = 12
const SHORT_LINK_TIMEOUT_MS = 8_000
// Hosts of Deezer's share links, which redirect to a deezer.com page.
const SHORT_LINK_HOSTS = new Set(['link.deezer.com', 'deezer.page.link', 'dzr.page.link'])
const DEEZER_PAGE_PATTERN = /deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist)\/(\d+)/i

type LinkKind = 'track' | 'album' | 'playlist'
type LookupKind = LinkKind | 'search'

interface DeezerLink {
  kind: LinkKind
  id: string
}

export interface LookupItem {
  release: Release
  // The songs that led to this release (the linked track, playlist entries or search hits).
  tracks: string[]
}

function parseDeezerPage(text: string): DeezerLink | null {
  const match = DEEZER_PAGE_PATTERN.exec(text)
  return match ? { kind: match[1].toLowerCase() as LinkKind, id: match[2] } : null
}

function parseUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

// Follows a share link's redirect; only Deezer's own short-link hosts are fetched.
async function resolveShortLink(url: URL): Promise<DeezerLink | null> {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(SHORT_LINK_TIMEOUT_MS) })
  const fromUrl = parseDeezerPage(response.url)

  if (fromUrl) {
    return fromUrl
  }

  // Some share links land on an intermediate page that only carries the target in its markup.
  return parseDeezerPage(await response.text())
}

// undefined: not a link, so the query is a search; null: a link Trackwave can't use.
async function toDeezerLink(query: string): Promise<DeezerLink | null | undefined> {
  const url = parseUrl(query)

  if (!url) {
    return undefined
  }

  const host = url.hostname.toLowerCase()

  if (SHORT_LINK_HOSTS.has(host)) {
    return resolveShortLink(url)
  }

  if (host === 'deezer.com' || host.endsWith('.deezer.com')) {
    return parseDeezerPage(`${host}${url.pathname}`)
  }

  return null
}

function toRelease(details: Awaited<ReturnType<typeof fetchDeezerRelease>>): Release {
  return { ...details, provider: 'deezer', spotifyUrl: details.externalUrl }
}

// Keeps the order the tracks came in, one entry per release.
function groupByRelease(tracks: DeezerTrackRef[], maxReleases = Infinity): Map<string, string[]> {
  const groups = new Map<string, string[]>()

  for (const track of tracks) {
    const titles = groups.get(track.albumId)

    if (titles) {
      if (!titles.includes(track.title)) {
        titles.push(track.title)
      }
    } else if (groups.size < maxReleases) {
      groups.set(track.albumId, [track.title])
    }
  }

  return groups
}

async function toLookupItems(groups: Map<string, string[]>): Promise<LookupItem[]> {
  const items: LookupItem[] = []

  // One after another: deezerFetch throttles anyway and album details are cached.
  for (const [albumId, tracks] of groups) {
    items.push({ release: toRelease(await fetchDeezerRelease(albumId)), tracks })
  }

  return items
}

async function lookupLink(link: DeezerLink): Promise<LookupItem[]> {
  switch (link.kind) {
    case 'album':
      return toLookupItems(new Map([[link.id, []]]))
    case 'track': {
      const track = await fetchDeezerTrack(link.id)
      return toLookupItems(new Map([[track.albumId, [track.title]]]))
    }
    case 'playlist':
      return toLookupItems(groupByRelease(await fetchDeezerPlaylistTracks(link.id)))
  }
}

router.get('/', async (req, res) => {
  const query = String(req.query.q ?? '').trim()

  if (!query) {
    res.status(400).json({ message: 'Query is required.' })
    return
  }

  try {
    const link = await toDeezerLink(query)

    if (link === null) {
      res.status(400).json({ message: 'Only Deezer track, album and playlist links are supported.' })
      return
    }

    const kind: LookupKind = link ? link.kind : 'search'
    const items = link
      ? await lookupLink(link)
      : await toLookupItems(groupByRelease(await searchDeezerTracks(query, SEARCH_TRACK_LIMIT), MAX_SEARCH_RELEASES))

    res.json({ kind, items })
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Lookup failed.' })
  }
})

export default router
