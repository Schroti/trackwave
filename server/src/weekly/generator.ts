// Puts together the weekly playlist, in the spirit of "Discover Weekly": songs you haven't heard by
// artists you listen to, plus songs by artists that are new to you and sound like what you play.
//
// Starting points ("seeds") are your most played artists in Maloja (the last 90 days count double),
// or the album artists in Navidrome when Maloja isn't set up. Candidates come from Deezer's related
// artists and, with a key, Last.fm's similar artists and similar songs. A candidate that several of
// your artists point to ranks higher, a widely known one lower (the "underground" factor). The final
// pick is drawn at random weighted by score, so two runs don't give the same playlist.

import {
  fetchDeezerArtistTopTracks,
  fetchDeezerRelatedArtists,
  searchDeezerArtistRefs,
  searchDeezerTrack,
  type DeezerArtistRef,
  type DeezerTopTrack,
} from '../deezer/client.js'
import { getDeezerRelease } from '../deezer/release.js'
import { getFollowedArtistsWithDetail, getRecentWeeklyTracks, getRecommendationBans } from '../db/syncStore.js'
import { getLastfmSimilarArtists, getLastfmSimilarTracks, isLastfmConfigured } from '../lastfm/client.js'
import { getMalojaTopArtists, getMalojaTopTracks, isMalojaConfigured, type MalojaTrackCount } from '../maloja/client.js'
import { getLibraryAlbums, isNavidromeConfigured } from '../navidrome/client.js'
import type { Release } from '../types.js'
import { getUndergroundFactor, getWeeklySize } from './settings.js'
import { AlbumIndex, artistKey, SongIndex } from './textMatch.js'

const RECENT_DAYS = 90
const SEED_COUNT = 40
// Seeds whose own unheard songs are considered.
const KNOWN_SEED_COUNT = 25
const KNOWN_TOP_TRACKS = 50
const LASTFM_SEED_COUNT = 25
const LASTFM_TRACK_SEED_COUNT = 10
// Songs of the last few playlists aren't suggested again.
const HISTORY_PLAYLISTS = 8
// From this many plays on, an artist counts as known rather than new.
const KNOWN_ARTIST_MIN_SCROBBLES = 5
const KNOWN_SHARE = 1 / 3
const SIMILAR_TRACK_SHARE = 0.15
// Candidate artists looked at more closely (Deezer id and fan count) before picking.
const NEW_SHORTLIST = 120
// A seed whose related artists don't fit the rest of your music still counts this much.
const MIN_COHERENCE = 0.1

export type WeeklyTrackKind = 'known' | 'new'
export type WeeklyTrackSource = 'artist' | 'related' | 'similarTrack'

export interface WeeklyTrack {
  trackId: string
  title: string
  artistId: string
  artistName: string
  artistNames: string[]
  albumId: string
  albumTitle: string
  coverUrl: string
  duration: number
  kind: WeeklyTrackKind
  source: WeeklyTrackSource
  // What from the listening history led here: artist names, or "Artist – Song" for similar songs.
  because: string[]
  // Deezer fans of the artist, where known.
  fans: number | null
  release: Release | null
}

export interface WeeklyStats {
  historySource: 'maloja' | 'navidrome'
  seeds: number
  heardSongs: number
  knownCandidates: number
  newCandidates: number
  similarTrackCandidates: number
  lastfm: boolean
  warnings: string[]
}

interface Seed {
  name: string
  weight: number
  deezer: DeezerArtistRef | null
  // 0..1: how well the seed's related artists on Deezer fit the rest of your music (see below).
  coherence: number
}

interface History {
  source: 'maloja' | 'navidrome'
  seeds: Seed[]
  heard: SongIndex
  heardCount: number
  library: AlbumIndex
  // Artist keys with enough plays (or followed / in the library) to not count as new.
  knownArtists: Set<string>
  recentTracks: MalojaTrackCount[]
}

interface Candidate {
  track: DeezerTopTrack
  score: number
  kind: WeeklyTrackKind
  source: WeeklyTrackSource
  because: string[]
  fans: number | null
}

class GenerationContext {
  readonly warnings: string[] = []

  warn(message: string): void {
    if (!this.warnings.includes(message)) {
      this.warnings.push(message)
    }
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Runs fn for every item; failures are reported once per label and left out of the result.
async function mapSettled<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  context: GenerationContext,
  label: string,
): Promise<Array<{ item: T; value: R }>> {
  const results = await Promise.allSettled(items.map((item) => fn(item)))
  const values: Array<{ item: T; value: R }> = []

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      values.push({ item: items[index], value: result.value })
    } else {
      context.warn(`${label}: ${describeError(result.reason)}`)
    }
  })

  return values
}

// Weighted random order without repetition (Efraimidis–Spirakis): higher scores tend to come first.
function weightedOrder<T>(items: T[], weight: (item: T) => number): T[] {
  return items
    .map((item) => ({ item, key: Math.pow(Math.random(), 1 / Math.max(weight(item), 1e-6)) }))
    .sort((a, b) => b.key - a.key)
    .map((entry) => entry.item)
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items]

  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[swap]] = [result[swap], result[index]]
  }

  return result
}

// 0 up to about 1,000 fans, then +1 for every tenfold.
function popularityPenalty(fans: number | null): number {
  return fans === null ? 0 : Math.max(0, Math.log10((fans + 1) / 1000))
}

async function loadHistory(context: GenerationContext): Promise<History> {
  const useMaloja = isMalojaConfigured()

  if (!useMaloja && !isNavidromeConfigured()) {
    throw new Error('No listening history: set up Maloja (or Navidrome) in the settings first.')
  }

  const library = new AlbumIndex()
  const knownArtists = new Set<string>()
  const weights = new Map<string, { name: string; weight: number }>()
  const addWeight = (name: string, weight: number) => {
    const key = artistKey(name)
    const entry = weights.get(key) ?? { name, weight: 0 }
    entry.weight += weight
    weights.set(key, entry)
  }

  let libraryArtistCounts = new Map<string, number>()

  if (isNavidromeConfigured()) {
    try {
      const albums = await getLibraryAlbums()

      for (const album of albums) {
        library.add(album.artist, album.name)
        knownArtists.add(artistKey(album.artist))
      }

      libraryArtistCounts = albums.reduce(
        (counts, album) => counts.set(album.artist, (counts.get(album.artist) ?? 0) + 1),
        new Map<string, number>(),
      )
    } catch (error) {
      context.warn(`Navidrome: ${describeError(error)}`)
    }
  }

  const heard = new SongIndex()
  let heardCount = 0
  let recentTracks: MalojaTrackCount[] = []

  if (useMaloja) {
    const [recentArtists, allArtists, allTracks, recent] = await Promise.all([
      getMalojaTopArtists(RECENT_DAYS),
      getMalojaTopArtists(),
      getMalojaTopTracks(),
      isLastfmConfigured() ? getMalojaTopTracks(RECENT_DAYS) : Promise.resolve([]),
    ])

    for (const entry of recentArtists) {
      addWeight(entry.artist, 2 * Math.log1p(entry.scrobbles))
    }

    for (const entry of allArtists) {
      addWeight(entry.artist, Math.log1p(entry.scrobbles))

      if (entry.scrobbles >= KNOWN_ARTIST_MIN_SCROBBLES) {
        knownArtists.add(artistKey(entry.artist))
      }
    }

    for (const track of allTracks) {
      heard.add(track.artists, track.title)
    }

    heardCount = allTracks.length
    recentTracks = recent
  } else {
    for (const [artist, count] of libraryArtistCounts) {
      addWeight(artist, 2 * Math.log1p(count))
    }
  }

  const followed = getFollowedArtistsWithDetail().filter((artist) => artist.provider === 'deezer')
  const followedById = new Map<string, DeezerArtistRef>()

  for (const artist of followed) {
    addWeight(artist.name, 1)
    knownArtists.add(artistKey(artist.name))
    followedById.set(artistKey(artist.name), { id: artist.id, name: artist.name, fans: 0 })
  }

  const topSeeds = [...weights.values()].sort((a, b) => b.weight - a.weight).slice(0, SEED_COUNT)

  // Maloja only knows names. Of the Deezer artists with exactly that name, the one whose songs you
  // have played the most stands in for it (Deezer has several "Luis", "Absent", ...).
  const resolved = await mapSettled(
    topSeeds,
    async (seed) => {
      const followedRef = followedById.get(artistKey(seed.name))

      if (followedRef) {
        return followedRef
      }

      const results = await searchDeezerArtistRefs(seed.name)
      const matches = results.filter((artist) => artistKey(artist.name) === artistKey(seed.name)).slice(0, 3)

      if (matches.length < 2 || !heardCount) {
        return matches[0] ?? null
      }

      const hits = await Promise.all(
        matches.map(async (artist) => {
          const tracks = await fetchDeezerArtistTopTracks(artist.id, KNOWN_TOP_TRACKS)
          return tracks.filter((track) => heard.has(track.artistNames, track.title)).length
        }),
      )
      const best = hits.indexOf(Math.max(...hits))
      return matches[best]
    },
    context,
    'Deezer artist search',
  )

  const seeds = resolved.map(({ item, value }) => ({ name: item.name, weight: item.weight, deezer: value, coherence: 1 }))

  return { source: useMaloja ? 'maloja' : 'navidrome', seeds, heard, heardCount, library, knownArtists, recentTracks }
}

interface Filters {
  isUsable: (track: DeezerTopTrack) => boolean
  usedArtists: Set<string>
  usedTracks: Set<string>
  // Artists that already came up as new in the last few playlists sit out for a while.
  recentNewArtists: Set<string>
}

function buildFilters(history: History): Filters {
  const recent = getRecentWeeklyTracks<WeeklyTrack>(HISTORY_PLAYLISTS)
  const recentIds = new Set(recent.map((track) => track.trackId))
  const bans = getRecommendationBans()
  const bannedIds = new Set(bans.map((ban) => ban.artistId))
  const bannedNames = new Set(bans.map((ban) => artistKey(ban.artistName)))

  return {
    isUsable: (track) =>
      !recentIds.has(track.id) &&
      !bannedIds.has(track.artistId) &&
      !track.artistNames.some((name) => bannedNames.has(artistKey(name))) &&
      !history.heard.has(track.artistNames, track.title) &&
      !history.library.has(track.artistNames, track.albumTitle),
    usedArtists: new Set(),
    usedTracks: new Set(),
    recentNewArtists: new Set(recent.filter((track) => track.kind === 'new').map((track) => track.artistId)),
  }
}

// Unheard songs by the artists you play most.
async function collectKnownCandidates(history: History, filters: Filters, context: GenerationContext) {
  const seeds = history.seeds.filter((seed) => seed.deezer).slice(0, KNOWN_SEED_COUNT)
  const maxWeight = Math.max(...seeds.map((seed) => seed.weight), 1)
  const results = await mapSettled(
    seeds,
    (seed) => fetchDeezerArtistTopTracks(seed.deezer!.id, KNOWN_TOP_TRACKS),
    context,
    'Deezer top tracks',
  )
  const candidates: Candidate[] = []

  for (const { item: seed, value: tracks } of results) {
    const maxRank = Math.max(...tracks.map((track) => track.rank), 1)

    for (const track of tracks) {
      if (!filters.isUsable(track)) {
        continue
      }

      candidates.push({
        track,
        score: (seed.weight / maxWeight) * seed.coherence * (0.4 + 0.6 * (track.rank / maxRank)),
        kind: 'known',
        source: 'artist',
        because: [seed.name],
        fans: null,
      })
    }
  }

  return candidates
}

interface NewArtistCandidate {
  name: string
  deezer: DeezerArtistRef | null
  // Contribution per seed name.
  contributions: Map<string, number>
}

// Artists you haven't really listened to yet that your artists point to.
async function collectNewArtists(history: History, context: GenerationContext): Promise<NewArtistCandidate[]> {
  const seedKeys = new Set(history.seeds.map((seed) => artistKey(seed.name)))
  const candidates = new Map<string, NewArtistCandidate>()
  const isNew = (name: string) => {
    const key = artistKey(name)
    return !seedKeys.has(key) && !history.knownArtists.has(key)
  }
  const contribute = (name: string, deezer: DeezerArtistRef | null, seed: Seed, amount: number) => {
    const key = artistKey(name)
    const candidate = candidates.get(key) ?? { name, deezer: null, contributions: new Map<string, number>() }
    candidate.deezer ??= deezer
    candidate.contributions.set(seed.name, (candidate.contributions.get(seed.name) ?? 0) + amount)
    candidates.set(key, candidate)
  }

  const deezerSeeds = history.seeds.filter((seed) => seed.deezer)
  const related = await mapSettled(
    deezerSeeds,
    (seed) => fetchDeezerRelatedArtists(seed.deezer!.id),
    context,
    'Deezer related artists',
  )

  // How many seeds list each artist as related.
  const relatedCounts = new Map<string, number>()

  for (const { value: artists } of related) {
    for (const artist of artists) {
      relatedCounts.set(artistKey(artist.name), (relatedCounts.get(artistKey(artist.name)) ?? 0) + 1)
    }
  }

  for (const { item: seed, value: artists } of related) {
    // Deezer sometimes merges two artists of the same name into one page; its related artists then
    // belong to the other one and have nothing to do with the rest of your music (and so do some of
    // its top songs). A seed counts in proportion to how many of its related artists you know or other
    // seeds also point to.
    const fitting = artists.filter((artist) => {
      const key = artistKey(artist.name)
      return seedKeys.has(key) || history.knownArtists.has(key) || (relatedCounts.get(key) ?? 0) > 1
    }).length
    seed.coherence = artists.length ? Math.max(MIN_COHERENCE, fitting / artists.length) : 1

    artists.forEach((artist, index) => {
      if (isNew(artist.name)) {
        // Deezer lists the closest first; the 20th still counts for a bit less than half.
        contribute(artist.name, artist, seed, seed.weight * seed.coherence * (1 - (index / artists.length) * 0.6))
      }
    })
  }

  if (isLastfmConfigured()) {
    const similar = await mapSettled(
      history.seeds.slice(0, LASTFM_SEED_COUNT),
      (seed) => getLastfmSimilarArtists(seed.name),
      context,
      'Last.fm similar artists',
    )

    for (const { item: seed, value: artists } of similar) {
      for (const artist of artists) {
        if (isNew(artist.name)) {
          contribute(artist.name, null, seed, seed.weight * artist.match)
        }
      }
    }
  }

  return [...candidates.values()]
}

function rawNewScore(candidate: NewArtistCandidate): number {
  const total = [...candidate.contributions.values()].reduce((sum, value) => sum + value, 0)
  // Several of your artists pointing to the same one is the strongest hint.
  return total * (1 + 0.3 * (candidate.contributions.size - 1))
}

function topContributors(candidate: NewArtistCandidate, count = 3): string[] {
  return [...candidate.contributions.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([name]) => name)
}

// Turns the best new artists into songs: each artist's most popular song you haven't heard.
async function pickNewArtistTracks(
  artists: NewArtistCandidate[],
  needed: number,
  filters: Filters,
  context: GenerationContext,
): Promise<Candidate[]> {
  const underground = getUndergroundFactor()
  const shortlist = artists.sort((a, b) => rawNewScore(b) - rawNewScore(a)).slice(0, NEW_SHORTLIST)

  // Last.fm-only names still need their Deezer artist (and fan count).
  await mapSettled(
    shortlist.filter((candidate) => !candidate.deezer),
    async (candidate) => {
      const results = await searchDeezerArtistRefs(candidate.name)
      candidate.deezer = results.find((artist) => artistKey(artist.name) === artistKey(candidate.name)) ?? null
    },
    context,
    'Deezer artist search',
  )

  const scored = shortlist
    .filter(
      (candidate) =>
        candidate.deezer &&
        !filters.usedArtists.has(candidate.deezer.id) &&
        !filters.recentNewArtists.has(candidate.deezer.id),
    )
    .map((candidate) => ({
      candidate,
      score: rawNewScore(candidate) / (1 + underground * popularityPenalty(candidate.deezer!.fans)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(needed * 3, needed + 10))

  const picks: Candidate[] = []

  // The square root flattens the scores a bit, so the same front runners don't win every week.
  for (const { candidate, score } of weightedOrder(scored, (entry) => Math.sqrt(entry.score))) {
    if (picks.length >= needed) {
      break
    }

    const deezer = candidate.deezer!

    if (filters.usedArtists.has(deezer.id)) {
      continue
    }

    let tracks: DeezerTopTrack[]

    try {
      tracks = await fetchDeezerArtistTopTracks(deezer.id, 10)
    } catch (error) {
      context.warn(`Deezer top tracks: ${describeError(error)}`)
      continue
    }

    const track = tracks.find(
      (item) => item.artistId === deezer.id && filters.isUsable(item) && !filters.usedTracks.has(item.id),
    )

    if (!track) {
      continue
    }

    filters.usedArtists.add(deezer.id)
    filters.usedTracks.add(track.id)
    picks.push({
      track,
      score,
      kind: 'new',
      source: 'related',
      because: topContributors(candidate),
      fans: deezer.fans,
    })
  }

  return picks
}

// Last.fm's similar songs to what you played most recently.
async function collectSimilarTracks(history: History, filters: Filters, context: GenerationContext) {
  if (!isLastfmConfigured() || !history.recentTracks.length) {
    return []
  }

  const seedTracks = history.recentTracks.slice(0, LASTFM_TRACK_SEED_COUNT)
  const similar = await mapSettled(
    seedTracks,
    (seed) => getLastfmSimilarTracks(seed.artists[0], seed.title, 15),
    context,
    'Last.fm similar songs',
  )
  const byKey = new Map<string, { title: string; artist: string; score: number; because: Set<string> }>()

  for (const { item: seed, value: tracks } of similar) {
    for (const track of tracks) {
      if (history.heard.has([track.artist], track.title)) {
        continue
      }

      const key = `${artistKey(track.artist)}|${track.title.toLowerCase()}`
      const entry = byKey.get(key) ?? { title: track.title, artist: track.artist, score: 0, because: new Set() }
      entry.score += track.match * Math.log1p(seed.scrobbles)
      entry.because.add(`${seed.artists[0]} – ${seed.title}`)
      byKey.set(key, entry)
    }
  }

  const best = [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, 20)
  const resolved = await mapSettled(
    best,
    (entry) => searchDeezerTrack(entry.artist, entry.title),
    context,
    'Deezer song search',
  )

  return resolved
    .filter(({ value }) => value && filters.isUsable(value))
    .map(
      ({ item, value }): Candidate => ({
        track: value!,
        score: item.score,
        kind: history.knownArtists.has(artistKey(value!.artistName)) ? 'known' : 'new',
        source: 'similarTrack',
        because: [...item.because].slice(0, 2),
        fans: null,
      }),
    )
}

// Takes up to `count` candidates in weighted random order, one song per artist.
function take(candidates: Candidate[], count: number, filters: Filters): Candidate[] {
  const picks: Candidate[] = []

  for (const candidate of weightedOrder(candidates, (item) => item.score)) {
    if (picks.length >= count) {
      break
    }

    if (filters.usedTracks.has(candidate.track.id) || filters.usedArtists.has(candidate.track.artistId)) {
      continue
    }

    filters.usedTracks.add(candidate.track.id)
    filters.usedArtists.add(candidate.track.artistId)
    picks.push(candidate)
  }

  return picks
}

async function toWeeklyTrack(candidate: Candidate): Promise<WeeklyTrack> {
  const { track } = candidate
  let release: Release | null = null

  try {
    release = await getDeezerRelease(track.albumId)
  } catch {
    // The page can still play and link the song; only the download button needs the release.
  }

  return {
    trackId: track.id,
    title: track.title,
    artistId: track.artistId,
    artistName: track.artistName,
    artistNames: track.artistNames,
    albumId: track.albumId,
    albumTitle: track.albumTitle,
    coverUrl: track.coverUrl,
    duration: track.duration,
    kind: candidate.kind,
    source: candidate.source,
    because: candidate.because,
    fans: candidate.fans,
    release,
  }
}

export async function generateWeeklyTracks(): Promise<{ tracks: WeeklyTrack[]; stats: WeeklyStats }> {
  const context = new GenerationContext()
  const size = getWeeklySize()
  const history = await loadHistory(context)

  if (!history.seeds.some((seed) => seed.deezer)) {
    throw new Error(
      context.warnings[0] ?? 'None of your most played artists could be found on Deezer, so there is nothing to start from.',
    )
  }

  const filters = buildFilters(history)
  // New artists first: that also rates how well each seed fits, which the known songs use.
  const [newArtists, similarTrackCandidates] = await Promise.all([
    collectNewArtists(history, context),
    collectSimilarTracks(history, filters, context),
  ])
  const knownCandidates = await collectKnownCandidates(history, filters, context)

  const similarPicks = take(similarTrackCandidates, Math.round(size * SIMILAR_TRACK_SHARE), filters)
  const knownPicks = take(knownCandidates, Math.round(size * KNOWN_SHARE), filters)
  const newPicks = await pickNewArtistTracks(
    newArtists,
    size - similarPicks.length - knownPicks.length,
    filters,
    context,
  )
  const picks = [...similarPicks, ...knownPicks, ...newPicks]

  // Too few new artists: fill up with more songs from the other pools.
  if (picks.length < size) {
    picks.push(...take([...similarTrackCandidates, ...knownCandidates], size - picks.length, filters))
  }

  const tracks = await Promise.all(shuffle(picks).map(toWeeklyTrack))

  return {
    tracks,
    stats: {
      historySource: history.source,
      seeds: history.seeds.filter((seed) => seed.deezer).length,
      heardSongs: history.heardCount,
      knownCandidates: knownCandidates.length,
      newCandidates: newArtists.length,
      similarTrackCandidates: similarTrackCandidates.length,
      lastfm: isLastfmConfigured(),
      warnings: context.warnings,
    },
  }
}
