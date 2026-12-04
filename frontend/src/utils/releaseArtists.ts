import type { Release, ReleaseArtist } from '../types'

// All main artists of a release (collabs have several), falling back to the single stored artist.
export function getReleaseArtists(release: Release): ReleaseArtist[] {
  return release.artists?.length ? release.artists : [{ id: release.artistId, name: release.artistName }]
}
