// Maloja, Navidrome, Last.fm and Deezer spell the same artist or song slightly differently
// ("feat." parts, remaster notes, case, punctuation). These keys make them comparable.

// Parts that name extra artists or editions but don't make it a different song.
const NOISE_PATTERN =
  /\s*[([][^)\]]*\b(feat\.?|ft\.?|featuring|with|prod\.?|remaster(ed)?|explicit|clean|radio edit|album version|single version)\b[^)\]]*[)\]]/gi
const DASH_NOISE_PATTERN = /\s+-\s+.*\b(remaster(ed)?|explicit|radio edit|album version|single version)\b.*$/i
const INLINE_FEAT_PATTERN = /\s+(feat\.?|ft\.?|featuring)\s+.*$/i

function compact(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\$/g, 's')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

export function artistKey(name: string): string {
  return compact(name) || name.trim().toLowerCase()
}

export function titleKey(title: string): string {
  const stripped = title.replace(NOISE_PATTERN, '').replace(DASH_NOISE_PATTERN, '').replace(INLINE_FEAT_PATTERN, '')
  return compact(stripped) || compact(title) || title.trim().toLowerCase()
}

// Songs by title, each with the artists credited on it.
export class SongIndex {
  private readonly byTitle = new Map<string, Set<string>[]>()

  add(artists: string[], title: string): void {
    const key = titleKey(title)
    const entries = this.byTitle.get(key) ?? []
    entries.push(new Set(artists.map(artistKey)))
    this.byTitle.set(key, entries)
  }

  // Same title and at least one shared artist.
  has(artists: string[], title: string): boolean {
    const entries = this.byTitle.get(titleKey(title))

    if (!entries) {
      return false
    }

    const keys = artists.map(artistKey)
    return entries.some((entry) => keys.some((key) => entry.has(key)))
  }
}

// Navidrome albums by title, with their album artist as one string ("A, B", "A feat. B").
export class AlbumIndex {
  private readonly byTitle = new Map<string, string[]>()

  add(artist: string, title: string): void {
    const key = titleKey(title)
    this.byTitle.set(key, [...(this.byTitle.get(key) ?? []), compact(artist)])
  }

  has(artists: string[], title: string): boolean {
    const entries = this.byTitle.get(titleKey(title))

    if (!entries) {
      return false
    }

    const keys = artists.map(artistKey).filter(Boolean)
    return entries.some((entry) => keys.some((key) => entry.includes(key)))
  }
}
