// Deezer's internal gw-light API, used with the ARL Trackwave already keeps for deemix. Only for
// changes the public API can't make without an OAuth app, i.e. editing the user's playlists.
// It is the same API deemix uses itself, but undocumented, so it may change.

import { getDeemixArl } from '../deemix/client.js'

// Overridable only so the removal flow can be tested against a stand-in.
const GW_URL = process.env.DEEZER_GW_URL || 'https://www.deezer.com/ajax/gw-light.php'
const GW_TIMEOUT_MS = 15_000

interface GwResponse<T> {
  // Deezer returns [] when all is well and an object keyed by error name otherwise.
  error?: unknown[] | Record<string, unknown>
  results?: T
}

interface GwUserData {
  checkForm?: string
  USER?: { USER_ID?: number | string }
}

let session: { arl: string; sid: string | null; token: string } | null = null

function hasError(response: GwResponse<unknown>): boolean {
  const { error } = response
  return Array.isArray(error) ? error.length > 0 : Boolean(error && Object.keys(error).length)
}

function describeError(response: GwResponse<unknown>): string {
  return JSON.stringify(response.error)
}

async function callGw<T>(
  method: string,
  args: unknown,
  arl: string,
  sid: string | null,
  token: string,
): Promise<{ body: GwResponse<T>; sid: string | null }> {
  const params = new URLSearchParams({ api_version: '1.0', api_token: token, input: '3', method })
  const cookie = sid ? `arl=${arl}; sid=${sid}` : `arl=${arl}`
  const response = await fetch(`${GW_URL}?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(args ?? {}),
    signal: AbortSignal.timeout(GW_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`Deezer error ${response.status} on ${method}`)
  }

  const newSid = /(?:^|,\s*)sid=([^;]+)/.exec(response.headers.getSetCookie().join(', '))?.[1] ?? sid
  return { body: (await response.json()) as GwResponse<T>, sid: newSid }
}

async function openSession(arl: string): Promise<{ arl: string; sid: string | null; token: string }> {
  const { body, sid } = await callGw<GwUserData>('deezer.getUserData', {}, arl, null, 'null')
  const userId = Number(body.results?.USER?.USER_ID ?? 0)

  if (hasError(body) || !body.results?.checkForm || !userId) {
    throw new Error('Deezer did not accept the ARL (expired?), so the playlist cannot be changed.')
  }

  return { arl, sid, token: body.results.checkForm }
}

export function isDeezerGwAvailable(): boolean {
  return Boolean(getDeemixArl())
}

// Opens a fresh session, which fails when the ARL is missing or no longer valid.
export async function verifyDeezerGwLogin(): Promise<void> {
  const arl = getDeemixArl()

  if (!arl) {
    throw new Error('No Deezer ARL is stored in Trackwave, so the playlist cannot be changed.')
  }

  session = await openSession(arl)
}

// Runs a gw-light call with a cached session, opening a new one if the token was rejected.
async function callWithSession<T>(method: string, args: unknown): Promise<T | undefined> {
  const arl = getDeemixArl()

  if (!arl) {
    throw new Error('No Deezer ARL is stored in Trackwave, so the playlist cannot be changed.')
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!session || session.arl !== arl || attempt > 0) {
      session = await openSession(arl)
    }

    const { body, sid } = await callGw<T>(method, args, arl, session.sid, session.token)
    session.sid = sid

    if (!hasError(body)) {
      return body.results
    }

    if (attempt > 0) {
      throw new Error(`Deezer rejected ${method}: ${describeError(body)}`)
    }
  }

  return undefined
}

export async function removeSongsFromDeezerPlaylist(playlistId: string, trackIds: string[]): Promise<void> {
  if (!trackIds.length) {
    return
  }

  // Deezer's web player sends playlist_id, deemix's SDK PLAYLIST_ID; unknown keys are ignored.
  await callWithSession('playlist.deleteSongs', {
    playlist_id: playlistId,
    PLAYLIST_ID: playlistId,
    songs: trackIds.map((id) => [id, 0]),
  })
}

// Creates a private playlist (status 1) with the given songs and returns its id.
export async function createDeezerPlaylist(title: string, description: string, trackIds: string[]): Promise<string> {
  const playlistId = await callWithSession<number | string>('playlist.create', {
    title,
    description,
    status: 1,
    songs: trackIds.map((id) => [id, 0]),
  })

  if (!playlistId) {
    throw new Error('Deezer did not return the new playlist.')
  }

  return String(playlistId)
}

export async function addSongsToDeezerPlaylist(playlistId: string, trackIds: string[]): Promise<void> {
  if (!trackIds.length) {
    return
  }

  await callWithSession('playlist.addSongs', {
    playlist_id: playlistId,
    PLAYLIST_ID: playlistId,
    songs: trackIds.map((id, index) => [id, index]),
  })
}
