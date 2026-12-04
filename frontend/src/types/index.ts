export interface Artist {
  id: string
  name: string
  imageUrl?: string
  genres: string[]
  followedAt: string
  provider: 'spotify' | 'deezer'
  externalUrl: string
  spotifyUrl: string
}

export type ReleaseType = 'album' | 'single' | 'compilation'
export type ReleaseDatePrecision = 'year' | 'month' | 'day'

export interface ReleaseArtist {
  id: string
  name: string
}

export interface Release {
  id: string
  artistId: string
  artistName: string
  // All main artists, primary first. Missing in snapshots stored before it existed.
  artists?: ReleaseArtist[]
  title: string
  type: ReleaseType
  releaseDate: string
  releaseDatePrecision: ReleaseDatePrecision
  coverUrl: string
  provider: 'spotify' | 'deezer'
  externalUrl: string
  spotifyUrl: string
  totalTracks: number
}

export interface SearchArtistsResponse {
  artists: Artist[]
}

export interface ArtistReleasesResponse {
  artistId: string
  releases: Release[]
}

export interface ArtistDetailResponse {
  provider: 'spotify' | 'deezer'
  artist: Artist
}
