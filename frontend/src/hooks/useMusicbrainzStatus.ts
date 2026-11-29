import { useCallback, useEffect, useState } from 'react'
import { getMusicbrainzStatus, type MusicbrainzStatus } from '../services/api'

export interface UseMusicbrainzStatusResult {
  status: MusicbrainzStatus | null
  isRechecking: boolean
  recheck: () => Promise<void>
}

// MusicBrainz being briefly unreachable (or not having indexed something yet) is expected and
// non-critical, unlike the rest of this app's API calls — so failures here never surface as a
// user-facing error, they just mean no badge is shown (status stays null).
export function useMusicbrainzStatus(
  url: string | undefined,
  entity: 'release' | 'artist',
  enabled: boolean,
): UseMusicbrainzStatusResult {
  const [status, setStatus] = useState<MusicbrainzStatus | null>(null)
  const [isRechecking, setIsRechecking] = useState(false)

  useEffect(() => {
    if (!enabled || !url) {
      return
    }

    let cancelled = false

    getMusicbrainzStatus(url, entity)
      .then((result) => {
        if (!cancelled) {
          setStatus(result)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [url, entity, enabled])

  // Bypasses the server cache, e.g. right after submitting a release via Harmony.
  // A failed recheck keeps the previous badge instead of hiding it.
  const recheck = useCallback(async () => {
    if (!url) {
      return
    }

    setIsRechecking(true)

    try {
      setStatus(await getMusicbrainzStatus(url, entity, true))
    } catch {
      // keep the previous status
    } finally {
      setIsRechecking(false)
    }
  }, [url, entity])

  return { status, isRechecking, recheck }
}
