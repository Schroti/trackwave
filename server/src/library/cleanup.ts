// Finds singles that came out again on an album: duplicates in the Navidrome library, and songs
// Maloja still counts for the single, since Maloja keeps a song on the album it first saw it on.

import { removeFromBeets, isBeetsConfigured } from '../beets/client.js'
import {
  associateMalojaTracksToAlbum,
  getMalojaAlbums,
  getMalojaTracks,
  isMalojaConfigured,
  isMalojaEditable,
  MalojaConflictError,
  mergeMalojaAlbums,
  mergeMalojaTracks,
  renameMalojaAlbum,
  type MalojaAlbum,
  type MalojaTrack,
} from '../maloja/client.js'
import {
  getLibraryAlbums,
  getLibrarySongs,
  isNavidromeConfigured,
  isSingleAlbum,
  startNavidromeScan,
  type LibraryAlbum,
  type LibrarySong,
} from '../navidrome/client.js'
import { artistKey, artistsOverlap, splitArtistCredit, titleKey } from '../weekly/textMatch.js'

const ANALYSIS_TTL_MS = 10 * 60 * 1000

export interface CleanupAlbumRef {
  id: string
  name: string
  artist: string
}

// A single in the library whose songs are also on an album there.
export interface DuplicateSingle {
  single: CleanupAlbumRef & { mbid: string | null; songCount: number }
  album: CleanupAlbumRef
  // Songs of the single that the album has, and the ones it doesn't (B-sides, other versions).
  tracks: string[]
  otherTracks: string[]
}

type MalojaStep =
  | { type: 'associate'; trackId: number; albumId: number }
  | { type: 'merge'; trackId: number; targetTrackId: number }

// Songs Maloja counts for a single although they are on an album in the library.
export interface MalojaFix {
  key: string
  artist: string
  fromAlbum: string
  toAlbum: string
  tracks: Array<{ id: number; title: string; scrobbles: number }>
  // How it gets fixed: move the songs to the album Maloja already knows, or (when Maloja has no
  // such album yet) rename the single's album. null when it can't be fixed automatically.
  mode: 'move' | 'rename' | null
}

// One album that Maloja keeps several times, once per set of album artists (it files an album
// under the artists of the first song it saw from it, e.g. "A, B" for a feature).
export interface MalojaAlbumMerge {
  key: string
  title: string
  // The entry that stays: the most played one.
  target: { id: number; artists: string[]; scrobbles: number }
  sources: Array<{ id: number; artists: string[]; scrobbles: number }>
  // Whether Navidrome has an album with this title by these artists, i.e. it surely is one album.
  inLibrary: boolean
}

export interface CleanupAnalysis {
  navidromeConfigured: boolean
  malojaConfigured: boolean
  malojaEditable: boolean
  beetsConfigured: boolean
  duplicates: DuplicateSingle[]
  malojaFixes: MalojaFix[]
  malojaAlbumMerges: MalojaAlbumMerge[]
  malojaError?: string
  generatedAt: string
}

interface MalojaPlan {
  fix: MalojaFix
  steps: MalojaStep[]
  rename: { albumId: number; title: string } | null
  // The library album the songs belong to, and the artists to look for it under in Maloja.
  targetLibraryId: string
  targetArtists: string[]
}

interface AnalysisState {
  analysis: CleanupAnalysis
  plans: Map<string, MalojaPlan>
  albumMerges: Map<string, MalojaAlbumMerge>
  loadedAt: number
}

let cache: AnalysisState | null = null
let pending: Promise<AnalysisState> | null = null
// Removed singles stay in Navidrome's list until its scan is done.
const removedAlbumIds = new Set<string>()

function songArtists(song: LibrarySong): string[] {
  return song.artists.length ? song.artists : splitArtistCredit(song.artist)
}

function albumArtists(album: LibraryAlbum): string[] {
  return album.artists.length ? album.artists : splitArtistCredit(album.artist)
}

function albumRef(album: LibraryAlbum): CleanupAlbumRef {
  return { id: album.id, name: album.name, artist: album.artist }
}

function isCompilation(album: LibraryAlbum): boolean {
  return album.releaseTypes.includes('compilation')
}

// Prefers real albums over EPs, then the bigger release.
function rankTarget(album: LibraryAlbum): number {
  return (album.releaseTypes.includes('album') ? 1000 : 0) + album.songCount
}

interface Placement {
  song: LibrarySong
  album: LibraryAlbum
}

// Songs on albums and EPs (not singles or compilations), by title.
function buildAlbumSongIndex(songs: LibrarySong[], albumsById: Map<string, LibraryAlbum>): Map<string, Placement[]> {
  const index = new Map<string, Placement[]>()

  for (const song of songs) {
    const album = albumsById.get(song.albumId)

    if (!album || isSingleAlbum(album) || isCompilation(album)) {
      continue
    }

    const key = titleKey(song.title)
    index.set(key, [...(index.get(key) ?? []), { song, album }])
  }

  return index
}

function findAlbumPlacements(index: Map<string, Placement[]>, title: string, artists: string[], excludeTitle?: string) {
  return (index.get(titleKey(title)) ?? []).filter(
    (placement) =>
      artistsOverlap(artists, songArtists(placement.song)) &&
      (excludeTitle === undefined || titleKey(placement.album.name) !== titleKey(excludeTitle)),
  )
}

function findDuplicates(albums: LibraryAlbum[], songs: LibrarySong[], index: Map<string, Placement[]>): DuplicateSingle[] {
  const songsByAlbum = new Map<string, LibrarySong[]>()

  for (const song of songs) {
    songsByAlbum.set(song.albumId, [...(songsByAlbum.get(song.albumId) ?? []), song])
  }

  const duplicates: DuplicateSingle[] = []

  for (const single of albums) {
    if (!isSingleAlbum(single) || removedAlbumIds.has(single.id)) {
      continue
    }

    const singleSongs = songsByAlbum.get(single.id) ?? []
    const hits = new Map<string, { album: LibraryAlbum; titles: string[] }>()

    for (const song of singleSongs) {
      for (const { album } of findAlbumPlacements(index, song.title, songArtists(song))) {
        const entry = hits.get(album.id) ?? { album, titles: [] }
        entry.titles.push(song.title)
        hits.set(album.id, entry)
      }
    }

    const best = [...hits.values()].sort(
      (left, right) => right.titles.length - left.titles.length || rankTarget(right.album) - rankTarget(left.album),
    )[0]

    if (!best) {
      continue
    }

    // The title song has to be on the album, or all of the single's songs.
    const titleSongOnAlbum = best.titles.some((title) => titleKey(title) === titleKey(single.name))

    if (!titleSongOnAlbum && best.titles.length < singleSongs.length) {
      continue
    }

    const matched = new Set(best.titles)

    duplicates.push({
      single: { ...albumRef(single), mbid: single.mbid, songCount: single.songCount },
      album: albumRef(best.album),
      tracks: [...matched],
      otherTracks: singleSongs.map((song) => song.title).filter((title) => !matched.has(title)),
    })
  }

  return duplicates.sort((left, right) => left.single.artist.localeCompare(right.single.artist))
}

function malojaAlbumKey(title: string, artists: string[]): string {
  return `${title}\u0000${[...artists].sort().join('\u0000')}`
}

function planMalojaFixes(
  tracks: MalojaTrack[],
  malojaAlbums: MalojaAlbum[],
  libraryAlbums: LibraryAlbum[],
  index: Map<string, Placement[]>,
): Map<string, MalojaPlan> {
  const albumsByKey = new Map(malojaAlbums.map((album) => [malojaAlbumKey(album.title, album.artists), album]))
  const libraryByTitle = new Map<string, LibraryAlbum[]>()

  for (const album of libraryAlbums) {
    const key = titleKey(album.name)
    libraryByTitle.set(key, [...(libraryByTitle.get(key) ?? []), album])
  }

  const tracksByAlbum = new Map<number, MalojaTrack[]>()
  const tracksByTitle = new Map<string, MalojaTrack[]>()

  for (const track of tracks) {
    const album = track.album ? albumsByKey.get(malojaAlbumKey(track.album.title, track.album.artists)) : undefined

    if (album) {
      tracksByAlbum.set(album.id, [...(tracksByAlbum.get(album.id) ?? []), track])
    }

    const key = titleKey(track.title)
    tracksByTitle.set(key, [...(tracksByTitle.get(key) ?? []), track])
  }

  const groups = new Map<string, { from: MalojaAlbum; target: LibraryAlbum; tracks: MalojaTrack[] }>()

  for (const track of tracks) {
    if (!track.album) {
      continue
    }

    const from = albumsByKey.get(malojaAlbumKey(track.album.title, track.album.artists))

    if (!from) {
      continue
    }

    const fromArtists = from.artists.length ? from.artists : track.artists
    const inLibrary = (libraryByTitle.get(titleKey(from.title)) ?? []).filter((album) =>
      artistsOverlap(fromArtists, albumArtists(album)),
    )

    // Only songs Maloja files under a single: one named like the song, or a single in the library.
    // A Maloja album that is a real album in the library is left alone.
    if (inLibrary.some((album) => !isSingleAlbum(album))) {
      continue
    }

    if (!inLibrary.length && titleKey(from.title) !== titleKey(track.title)) {
      continue
    }

    const target = findAlbumPlacements(index, track.title, track.artists, from.title)
      .map((placement) => placement.album)
      .sort((left, right) => rankTarget(right) - rankTarget(left))[0]

    if (!target) {
      continue
    }

    const key = `${from.id}:${target.id}`
    const group = groups.get(key) ?? { from, target, tracks: [] }
    group.tracks.push(track)
    groups.set(key, group)
  }

  const plans = new Map<string, MalojaPlan>()

  for (const [key, { from, target, tracks: groupTracks }] of groups) {
    const targetArtists = albumArtists(target)
    // Maloja may know the album several times (once per set of album artists); the most played
    // one is where moved songs go.
    const malojaTargets = malojaAlbums
      .filter(
        (album) =>
          album.id !== from.id &&
          titleKey(album.title) === titleKey(target.name) &&
          artistsOverlap(album.artists.length ? album.artists : targetArtists, targetArtists),
      )
      .sort((left, right) => right.scrobbles - left.scrobbles)
    const malojaTarget = malojaTargets[0]
    const steps: MalojaStep[] = []
    let mode: MalojaFix['mode'] = null
    let rename: MalojaPlan['rename'] = null

    if (malojaTarget) {
      mode = 'move'
      const targetTracks = malojaTargets.flatMap((album) => tracksByAlbum.get(album.id) ?? [])

      for (const track of groupTracks) {
        // The album version is its own Maloja track (e.g. spelled differently): merge into it.
        const twin = (tracksByTitle.get(titleKey(track.title)) ?? []).find(
          (candidate) =>
            candidate.id !== track.id &&
            targetTracks.includes(candidate) &&
            artistsOverlap(candidate.artists, track.artists),
        )

        steps.push(
          twin
            ? { type: 'merge', trackId: track.id, targetTrackId: twin.id }
            : { type: 'associate', trackId: track.id, albumId: malojaTarget.id },
        )
      }
    } else if ((tracksByAlbum.get(from.id) ?? []).every((track) => groupTracks.includes(track))) {
      // Maloja hasn't seen the album yet, but everything on the single is on it: renaming the
      // single's album turns it into the album.
      mode = 'rename'
      rename = { albumId: from.id, title: target.name }
    }

    plans.set(key, {
      fix: {
        key,
        artist: target.artist || from.artists.join(', '),
        fromAlbum: from.title,
        toAlbum: target.name,
        tracks: groupTracks.map((track) => ({ id: track.id, title: track.title, scrobbles: track.scrobbles })),
        mode,
      },
      steps,
      rename,
      targetLibraryId: target.id,
      targetArtists: [...new Set([...targetArtists, ...from.artists])],
    })
  }

  return plans
}

// Exact artist keys, with credits like "A, B" split; stricter than artistsOverlap, since a wrong
// album merge is hard to undo.
function exactArtistKeys(artists: string[]): Set<string> {
  return new Set(artists.flatMap(splitArtistCredit).map(artistKey).filter(Boolean))
}

// Groups Maloja albums with the same title that share an artist with the most played entry.
function planAlbumMerges(malojaAlbums: MalojaAlbum[], libraryAlbums: LibraryAlbum[]): Map<string, MalojaAlbumMerge> {
  const byTitle = new Map<string, MalojaAlbum[]>()

  for (const album of malojaAlbums) {
    const key = titleKey(album.title)
    byTitle.set(key, [...(byTitle.get(key) ?? []), album])
  }

  const libraryTitles = new Map<string, LibraryAlbum[]>()

  for (const album of libraryAlbums) {
    const key = titleKey(album.name)
    libraryTitles.set(key, [...(libraryTitles.get(key) ?? []), album])
  }

  const merges = new Map<string, MalojaAlbumMerge>()

  for (const [key, entries] of byTitle) {
    if (entries.length < 2) {
      continue
    }

    const remaining = [...entries].sort((left, right) => right.scrobbles - left.scrobbles)

    while (remaining.length > 1) {
      const target = remaining.shift()!
      const targetKeys = exactArtistKeys(target.artists)
      const sources = remaining.filter((album) => [...exactArtistKeys(album.artists)].some((key) => targetKeys.has(key)))

      if (!sources.length) {
        continue
      }

      for (const source of sources) {
        remaining.splice(remaining.indexOf(source), 1)
      }

      const mergeKey = `albums:${target.id}`
      merges.set(mergeKey, {
        key: mergeKey,
        title: target.title,
        target: { id: target.id, artists: target.artists, scrobbles: target.scrobbles },
        sources: sources.map((album) => ({ id: album.id, artists: album.artists, scrobbles: album.scrobbles })),
        inLibrary: (libraryTitles.get(key) ?? []).some((album) => artistsOverlap(albumArtists(album), target.artists)),
      })
    }
  }

  return merges
}

async function analyze(): Promise<AnalysisState> {
  const navidromeConfigured = isNavidromeConfigured()
  const malojaConfigured = isMalojaConfigured()
  const base = {
    navidromeConfigured,
    malojaConfigured,
    malojaEditable: isMalojaEditable(),
    beetsConfigured: isBeetsConfigured(),
    generatedAt: new Date().toISOString(),
  }

  if (!navidromeConfigured) {
    return {
      analysis: { ...base, duplicates: [], malojaFixes: [], malojaAlbumMerges: [] },
      plans: new Map(),
      albumMerges: new Map(),
      loadedAt: Date.now(),
    }
  }

  const [albums, songs] = await Promise.all([getLibraryAlbums(), getLibrarySongs()])
  const albumsById = new Map(albums.map((album) => [album.id, album]))
  const index = buildAlbumSongIndex(songs, albumsById)
  const duplicates = findDuplicates(albums, songs, index)
  let plans = new Map<string, MalojaPlan>()
  let albumMerges = new Map<string, MalojaAlbumMerge>()
  let malojaError: string | undefined

  if (malojaConfigured) {
    try {
      const [tracks, malojaAlbums] = await Promise.all([getMalojaTracks(), getMalojaAlbums()])
      plans = planMalojaFixes(tracks, malojaAlbums, albums, index)
      albumMerges = planAlbumMerges(malojaAlbums, albums)
    } catch (error) {
      malojaError = error instanceof Error ? error.message : 'Maloja is not reachable.'
    }
  }

  const malojaFixes = [...plans.values()]
    .map((plan) => plan.fix)
    .sort((left, right) => left.artist.localeCompare(right.artist) || left.toAlbum.localeCompare(right.toAlbum))

  // Albums in the library first (surely one album), then the most played.
  const malojaAlbumMerges = [...albumMerges.values()].sort(
    (left, right) => Number(right.inLibrary) - Number(left.inLibrary) || right.target.scrobbles - left.target.scrobbles,
  )

  return {
    analysis: { ...base, duplicates, malojaFixes, malojaAlbumMerges, malojaError },
    plans,
    albumMerges,
    loadedAt: Date.now(),
  }
}

async function load(force: boolean): Promise<AnalysisState> {
  if (!force && cache && Date.now() - cache.loadedAt < ANALYSIS_TTL_MS) {
    return cache
  }

  pending ??= analyze()
    .then((result) => {
      cache = result
      return result
    })
    .finally(() => {
      pending = null
    })

  return pending
}

// The connection flags are read fresh, so a password saved in the meantime counts right away.
export async function getCleanupAnalysis(force = false): Promise<CleanupAnalysis> {
  const { analysis } = await load(force)
  return { ...analysis, malojaEditable: isMalojaEditable(), beetsConfigured: isBeetsConfigured() }
}

// After the Maloja or Navidrome connection changed.
export function forgetCleanupAnalysis(): void {
  cache = null
}

// Applies the fixes with these keys (all when keys is empty); returns how many were done and
// what went wrong. Plans are recomputed first, so stale ids from an old page can't be applied.
export async function applyMalojaFixes(keys: string[]): Promise<{ applied: number; errors: string[] }> {
  const { plans } = await load(true)
  const selected = keys.length ? keys.map((key) => plans.get(key)).filter((plan) => plan !== undefined) : [...plans.values()]
  const errors: string[] = []
  let applied = 0

  // Album a rename in this run turned into the library album: further singles of the same
  // album are moved there instead of being renamed too (Maloja refuses a second album of that name).
  const createdAlbums = new Map<string, number>()

  for (const plan of selected) {
    if (!plan.fix.mode) {
      continue
    }

    try {
      if (plan.rename) {
        await applyRename(plan, createdAlbums)
        applied += 1
        continue
      }

      const merges = plan.steps.filter((step) => step.type === 'merge')
      const moves = plan.steps.filter((step) => step.type === 'associate')

      for (const step of merges) {
        await mergeMalojaTracks(step.targetTrackId, [step.trackId])
      }

      if (moves.length) {
        await associateMalojaTracksToAlbum(
          moves[0].albumId,
          moves.map((step) => step.trackId),
        )
      }

      applied += 1
    } catch (error) {
      errors.push(`${plan.fix.fromAlbum} → ${plan.fix.toAlbum}: ${error instanceof Error ? error.message : 'failed'}`)

      // Without a working login nothing else will go through either.
      if (error instanceof Error && /password|login/i.test(error.message)) {
        break
      }
    }
  }

  cache = null
  return { applied, errors }
}

// Renames the single's album to the library album, or moves its songs onto that album when Maloja
// has it by now (made by an earlier rename, in this run or before).
async function applyRename(plan: MalojaPlan, createdAlbums: Map<string, number>): Promise<void> {
  const trackIds = plan.fix.tracks.map((track) => track.id)
  const known = createdAlbums.get(plan.targetLibraryId)

  if (known !== undefined) {
    await associateMalojaTracksToAlbum(known, trackIds)
    return
  }

  try {
    await renameMalojaAlbum(plan.rename!.albumId, plan.rename!.title)
    createdAlbums.set(plan.targetLibraryId, plan.rename!.albumId)
  } catch (error) {
    if (!(error instanceof MalojaConflictError)) {
      throw error
    }

    const existing = (await getMalojaAlbums())
      .filter((album) => titleKey(album.title) === titleKey(plan.rename!.title) && artistsOverlap(album.artists, plan.targetArtists))
      .sort((left, right) => right.scrobbles - left.scrobbles)[0]

    if (!existing) {
      throw error
    }

    await associateMalojaTracksToAlbum(existing.id, trackIds)
    createdAlbums.set(plan.targetLibraryId, existing.id)
  }
}

// Merges the split album entries with these keys (all when keys is empty).
export async function applyMalojaAlbumMerges(keys: string[]): Promise<{ applied: number; errors: string[] }> {
  const { albumMerges } = await load(true)
  const selected = keys.length
    ? keys.map((key) => albumMerges.get(key)).filter((merge) => merge !== undefined)
    : [...albumMerges.values()]
  const errors: string[] = []
  let applied = 0

  for (const merge of selected) {
    try {
      await mergeMalojaAlbums(
        merge.target.id,
        merge.sources.map((source) => source.id),
      )
      applied += 1
    } catch (error) {
      errors.push(`${merge.title}: ${error instanceof Error ? error.message : 'failed'}`)

      if (error instanceof Error && /password|login/i.test(error.message)) {
        break
      }
    }
  }

  cache = null
  return { applied, errors }
}

// Deletes a single that is also on an album from beets (files included) and rescans Navidrome.
export async function removeDuplicateSingle(albumId: string): Promise<void> {
  const { analysis } = await load(false)
  const duplicate = analysis.duplicates.find((entry) => entry.single.id === albumId)

  if (!duplicate) {
    throw new Error('This single is not (or no longer) a duplicate of an album.')
  }

  if (!duplicate.single.mbid) {
    throw new Error('This single has no MusicBrainz id, so beets can not find it: remove it by hand.')
  }

  await removeFromBeets(duplicate.single.mbid)
  removedAlbumIds.add(albumId)

  if (cache) {
    cache.analysis = {
      ...cache.analysis,
      duplicates: cache.analysis.duplicates.filter((entry) => entry.single.id !== albumId),
    }
  }

  await startNavidromeScan().catch(() => undefined)
}
