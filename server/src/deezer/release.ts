import type { Release } from '../types.js'
import { fetchDeezerRelease } from './client.js'

// A single Deezer release in the shape the download list stores.
export async function getDeezerRelease(albumId: string): Promise<Release> {
  const details = await fetchDeezerRelease(albumId)
  return { ...details, provider: 'deezer', spotifyUrl: details.externalUrl }
}
