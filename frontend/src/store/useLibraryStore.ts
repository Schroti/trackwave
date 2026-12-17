import { create } from 'zustand'
import { fetchLibraryAlbums, type LibraryAlbum, type LibraryAlbumsResponse } from '../services/api'
import type { Release } from '../types'

// Singles with more songs than this are not matched by their title song alone.
const SINGLE_MAX_TRACKS = 3

interface SongPlacement {
  artist: string
  album: string
}

interface LibraryStoreState {
  configured: boolean
  mbids: Set<string>
  // Normalized album title → normalized album artists with that title.
  artistsByTitle: Map<string, string[]>
  // Normalized song title → where it is on an album or EP (normalized artist, album name).
  songsByTitle: Map<string, SongPlacement[]>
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

function buildSongIndex({ albums, songs = [] }: LibraryAlbumsResponse): Map<string, SongPlacement[]> {
  const albumNames = new Map(albums.map((album) => [album.id, album.name]))
  const index = new Map<string, SongPlacement[]>()

  for (const [title, artist, albumId] of songs) {
    const key = normalize(title)
    const album = albumNames.get(albumId)

    if (key && album) {
      index.set(key, [...(index.get(key) ?? []), { artist: normalize(artist), album }])
    }
  }

  return index
}

// The album artist in the library may list more artists than Deezer does, or the other way round.
function artistsOverlap(left: string, right: string): boolean {
  return ` ${left} `.includes(` ${right} `) || ` ${right} `.includes(` ${left} `)
}

// '' (not in the library), 'release' (the release itself), or 'album:<name>' for a single whose
// song is on an album or EP in the library. A string, so the store selector stays stable.
export type LibraryMatch = '' | 'release' | `album:${string}`

// The MusicBrainz ID is exact (beets tags it); names are the fallback for untagged albums.
export function getLibraryMatch(state: LibraryStoreState, release: Release, mbid?: string): LibraryMatch {
  if (mbid && state.mbids.has(mbid)) {
    return 'release'
  }

  const artist = normalize(release.artistName)
  const title = normalize(release.title)

  if ((state.artistsByTitle.get(title) ?? []).some((candidate) => artistsOverlap(candidate, artist))) {
    return 'release'
  }

  if (release.type !== 'single' || release.totalTracks > SINGLE_MAX_TRACKS) {
    return ''
  }

  const placement = (state.songsByTitle.get(title) ?? []).find((candidate) => artistsOverlap(candidate.artist, artist))
  return placement ? `album:${placement.album}` : ''
}

export const useLibraryStore = create<LibraryStoreState>()((set, get) => ({
  configured: false,
  mbids: new Set(),
  artistsByTitle: new Map(),
  songsByTitle: new Map(),
  loadedAt: 0,
  hydrate: async () => {
    // Set up front, so page changes while this request runs don't start another one.
    set({ loadedAt: Date.now() })

    try {
      const response = await fetchLibraryAlbums()
      const { configured, albums } = response

      set({
        configured,
        mbids: new Set(albums.flatMap((album) => (album.mbid ? [album.mbid] : []))),
        artistsByTitle: buildTitleIndex(albums),
        songsByTitle: buildSongIndex(response),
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
