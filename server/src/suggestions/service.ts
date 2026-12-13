// Suggests artists to follow: ones with a lot of music in Navidrome and ones played a lot lately
// in Maloja, minus those already followed or ignored. Both sources only know artist names, so each
// suggestion is matched to a Deezer artist by name before it can be followed.

import { getFollowSuggestionIgnores, getFollowedArtistsWithDetail, type FollowSuggestionIgnore } from '../db/syncStore.js'
import { searchDeezerArtists } from '../deezer/client.js'
import { getMalojaTopArtists, isMalojaConfigured } from '../maloja/client.js'
import { getLibraryAlbums, isNavidromeConfigured, type LibraryAlbum } from '../navidrome/client.js'
import type { Artist } from '../types.js'
import { artistKey } from '../weekly/textMatch.js'

export const RECENT_DAYS = 30
const LIST_LIMIT = 24
// A few spare candidates per list, for ones that turn out to be followed under another name.
const CANDIDATE_SPARE = 6
const MIN_LIBRARY_ALBUMS = 2
const MIN_LIBRARY_SONGS = 15
const MIN_RECENT_SCROBBLES = 5
const DEEZER_SEARCH_LIMIT = 5
const RESOLVE_CONCURRENCY = 4

// Placeholder artists that libraries use for compilations and untagged files.
const PLACEHOLDER_KEYS = new Set([
  'variousartists',
  'various',
  'va',
  'unknownartist',
  'unknown',
  'artistsvarios',
  'verschiedeneinterpreten',
  'soundtrack',
])

// Separators that always join two different artists. "&", "and" and "x" are left alone, because
// they are just as often part of one name ("Simon & Garfunkel").
const ARTIST_SEPARATOR = /\s*(?:[,;/]|\s(?:feat\.?|ft\.?|featuring|with)\s)\s*/i

export interface FollowSuggestion {
  key: string
  name: string
  library: { albums: number; songs: number } | null
  recent: { scrobbles: number } | null
  // The Deezer artist the name was matched to; null when Deezer found nobody.
  artist: Artist | null
  // False when Deezer had no artist with exactly this name and the best hit was taken instead.
  exactMatch: boolean
}

export interface FollowSuggestionsResult {
  navidromeConfigured: boolean
  malojaConfigured: boolean
  recentDays: number
  library: FollowSuggestion[]
  recent: FollowSuggestion[]
  ignored: FollowSuggestionIgnore[]
  errors: string[]
}

interface Candidate {
  key: string
  name: string
  library: { albums: number; songs: number } | null
  recent: { scrobbles: number } | null
}

function albumArtists(album: LibraryAlbum): string[] {
  const names = album.artists.length ? album.artists : album.artist.split(ARTIST_SEPARATOR)
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))]
}

function isUsableKey(key: string): boolean {
  return Boolean(key) && !PLACEHOLDER_KEYS.has(key)
}

function countLibraryArtists(albums: LibraryAlbum[]): Map<string, { name: string; albums: number; songs: number }> {
  const counts = new Map<string, { name: string; albums: number; songs: number }>()

  for (const album of albums) {
    for (const name of albumArtists(album)) {
      const key = artistKey(name)

      if (!isUsableKey(key)) {
        continue
      }

      const entry = counts.get(key) ?? { name, albums: 0, songs: 0 }
      entry.albums += 1
      entry.songs += album.songCount
      counts.set(key, entry)
    }
  }

  return counts
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0

  const run = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await worker(items[index])
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

async function resolveDeezerArtist(name: string): Promise<{ artist: Artist | null; exactMatch: boolean }> {
  try {
    const hits = await searchDeezerArtists(name, DEEZER_SEARCH_LIMIT)
    const key = artistKey(name)
    const exact = hits.find((hit) => artistKey(hit.name) === key)
    const hit = exact ?? hits[0]

    if (!hit) {
      return { artist: null, exactMatch: false }
    }

    return {
      artist: {
        id: hit.id,
        name: hit.name,
        imageUrl: hit.imageUrl,
        genres: hit.genres,
        followedAt: '',
        provider: 'deezer',
        externalUrl: hit.externalUrl,
        spotifyUrl: hit.externalUrl,
      },
      exactMatch: Boolean(exact),
    }
  } catch {
    return { artist: null, exactMatch: false }
  }
}

export async function getFollowSuggestions(): Promise<FollowSuggestionsResult> {
  const navidromeConfigured = isNavidromeConfigured()
  const malojaConfigured = isMalojaConfigured()
  const errors: string[] = []

  const [albums, recentArtists] = await Promise.all([
    navidromeConfigured
      ? getLibraryAlbums().catch((error: unknown) => {
          errors.push(`Navidrome: ${error instanceof Error ? error.message : 'not reachable'}`)
          return [] as LibraryAlbum[]
        })
      : Promise.resolve([] as LibraryAlbum[]),
    malojaConfigured
      ? getMalojaTopArtists(RECENT_DAYS).catch((error: unknown) => {
          errors.push(`Maloja: ${error instanceof Error ? error.message : 'not reachable'}`)
          return []
        })
      : Promise.resolve([]),
  ])

  const followed = getFollowedArtistsWithDetail()
  const followedKeys = new Set(followed.map((artist) => artistKey(artist.name)))
  const followedIds = new Set(followed.filter((artist) => artist.provider === 'deezer').map((artist) => artist.id))
  const ignored = getFollowSuggestionIgnores()
  const ignoredKeys = new Set(ignored.map((entry) => entry.key))
  const isOpen = (key: string) => isUsableKey(key) && !followedKeys.has(key) && !ignoredKeys.has(key)

  const libraryCounts = countLibraryArtists(albums)
  const meetsLibraryMinimum = (library: Candidate['library']) =>
    Boolean(library && (library.albums >= MIN_LIBRARY_ALBUMS || library.songs >= MIN_LIBRARY_SONGS))
  const candidates = new Map<string, Candidate>()

  for (const [key, entry] of libraryCounts) {
    const library = { albums: entry.albums, songs: entry.songs }

    if (isOpen(key) && meetsLibraryMinimum(library)) {
      candidates.set(key, { key, name: entry.name, library, recent: null })
    }
  }

  for (const entry of recentArtists) {
    const key = artistKey(entry.artist)

    if (!isOpen(key) || entry.scrobbles < MIN_RECENT_SCROBBLES) {
      continue
    }

    const existing = candidates.get(key)

    if (existing) {
      existing.recent = { scrobbles: (existing.recent?.scrobbles ?? 0) + entry.scrobbles }
      continue
    }

    // Library numbers are shown even when they are too small for the library list.
    const library = libraryCounts.get(key)
    candidates.set(key, {
      key,
      name: entry.artist,
      library: library ? { albums: library.albums, songs: library.songs } : null,
      recent: { scrobbles: entry.scrobbles },
    })
  }

  // Artists found in both sources come first in each list.
  const inBoth = (candidate: Candidate) => (meetsLibraryMinimum(candidate.library) && candidate.recent ? 1 : 0)
  const all = [...candidates.values()]
  const libraryCandidates = all
    .filter((candidate) => meetsLibraryMinimum(candidate.library))
    .sort(
      (a, b) =>
        inBoth(b) - inBoth(a) || b.library!.albums - a.library!.albums || b.library!.songs - a.library!.songs,
    )
    .slice(0, LIST_LIMIT + CANDIDATE_SPARE)
  const recentCandidates = all
    .filter((candidate) => candidate.recent)
    .sort((a, b) => inBoth(b) - inBoth(a) || b.recent!.scrobbles - a.recent!.scrobbles)
    .slice(0, LIST_LIMIT + CANDIDATE_SPARE)

  const toResolve = [...new Map([...libraryCandidates, ...recentCandidates].map((c) => [c.key, c])).values()]
  const resolved = new Map<string, FollowSuggestion>()

  await mapWithConcurrency(toResolve, RESOLVE_CONCURRENCY, async (candidate) => {
    const match = await resolveDeezerArtist(candidate.name)

    // Followed under a slightly different spelling.
    if (match.artist && followedIds.has(match.artist.id)) {
      return
    }

    resolved.set(candidate.key, { ...candidate, ...match })
  })

  const finish = (list: Candidate[]) =>
    list
      .map((candidate) => resolved.get(candidate.key))
      .filter((suggestion): suggestion is FollowSuggestion => Boolean(suggestion))
      .slice(0, LIST_LIMIT)

  return {
    navidromeConfigured,
    malojaConfigured,
    recentDays: RECENT_DAYS,
    library: finish(libraryCandidates),
    recent: finish(recentCandidates),
    ignored,
    errors,
  }
}
