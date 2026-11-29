import { create } from 'zustand'
import { fetchLibraryAlbums, type LibraryAlbum } from '../services/api'
import type { Release } from '../types'

interface LibraryStoreState {
  configured: boolean
  mbids: Set<string>
  // Normalized album title → normalized album artists with that title.
  artistsByTitle: Map<string, string[]>
  loadedAt: number
  hydrate: () => Promise<void>
  // Reloads only if the last load is older than maxAgeMs, e.g. on every page change.
  refresh: (maxAgeMs: number) => Promise<void>
}

// Case, accents, punctuation and "(feat. …)" differ between Deezer and the tags beets writes.
function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*[([](?:feat|ft|with)\.?\s[^)\]]*[)\]]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function buildTitleIndex(albums: LibraryAlbum[]): Map<string, string[]> {
  const index = new Map<string, string[]>()

  for (const album of albums) {
    const title = normalize(album.name)
    index.set(title, [...(index.get(title) ?? []), normalize(album.artist)])
  }

  return index
}

// The album artist in the library may list more artists than Deezer does, or the other way round.
function artistsOverlap(left: string, right: string): boolean {
  return ` ${left} `.includes(` ${right} `) || ` ${right} `.includes(` ${left} `)
}

// The MusicBrainz ID is exact (beets tags it); names are the fallback for untagged albums.
export function isReleaseInLibrary(state: LibraryStoreState, release: Release, mbid?: string): boolean {
  if (mbid && state.mbids.has(mbid)) {
    return true
  }

  const artist = normalize(release.artistName)
  return (state.artistsByTitle.get(normalize(release.title)) ?? []).some((candidate) => artistsOverlap(candidate, artist))
}

export const useLibraryStore = create<LibraryStoreState>()((set, get) => ({
  configured: false,
  mbids: new Set(),
  artistsByTitle: new Map(),
  loadedAt: 0,
  hydrate: async () => {
    // Set up front, so page changes while this request runs don't start another one.
    set({ loadedAt: Date.now() })

    try {
      const { configured, albums } = await fetchLibraryAlbums()

      set({
        configured,
        mbids: new Set(albums.flatMap((album) => (album.mbid ? [album.mbid] : []))),
        artistsByTitle: buildTitleIndex(albums),
      })
    } catch {
      // Navidrome being unreachable only means no library badges.
    }
  },
  refresh: async (maxAgeMs) => {
    if (Date.now() - get().loadedAt >= maxAgeMs) {
      await get().hydrate()
    }
  },
}))
