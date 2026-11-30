import { useEffect, useState } from 'react'
import { getMusicbrainzStatus, type MusicbrainzStatus } from '../services/api'

export interface UseMusicbrainzStatusResult {
  status: MusicbrainzStatus | null
  isRechecking: boolean
  recheck: () => Promise<void>
}

// Waits before trying a failed lookup again (MusicBrainz is busy or briefly unreachable).
const RETRY_DELAYS_MS = [5_000, 20_000, 60_000]

// Answers seen in this tab, so a card or row that mounts again shows its badge right away instead of
// waiting for the server; it is still asked once more in the background.
const knownStatuses = new Map<string, MusicbrainzStatus>()

function statusKey(url: string, entity: string): string {
  return `${entity}:${url}`
}

// MusicBrainz being briefly unreachable (or not having indexed something yet) is expected and
// non-critical, unlike the rest of this app's API calls — so failures here never surface as a
// user-facing error; the lookup is just retried a few times and no badge is shown meanwhile.
export function useMusicbrainzStatus(
  url: string | undefined,
  entity: 'release' | 'artist',
  enabled: boolean,
  priority: 'high' | 'normal' = 'normal',
): UseMusicbrainzStatusResult {
  const key = url ? statusKey(url, entity) : null
  const [loaded, setLoaded] = useState<{ key: string; status: MusicbrainzStatus } | null>(null)
  const [isRechecking, setIsRechecking] = useState(false)
  const status = (loaded?.key === key ? loaded?.status : undefined) ?? (key ? knownStatuses.get(key) : undefined) ?? null

  useEffect(() => {
    if (!enabled || !url || !key) {
      return
    }

    // Leaving the page cancels the request, so the server drops it from its MusicBrainz queue.
    const controller = new AbortController()
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const load = (attempt: number) => {
      getMusicbrainzStatus(url, entity, false, { priority, signal: controller.signal })
        .then((result) => {
          knownStatuses.set(key, result)
          setLoaded({ key, status: result })
        })
        .catch(() => {
          if (!controller.signal.aborted && attempt < RETRY_DELAYS_MS.length) {
            retryTimer = setTimeout(() => load(attempt + 1), RETRY_DELAYS_MS[attempt])
          }
        })
    }

    load(0)

    return () => {
      controller.abort()
      clearTimeout(retryTimer)
    }
  }, [url, key, entity, enabled, priority])

  // Bypasses the server cache, e.g. right after submitting a release via Harmony.
  // A failed recheck keeps the previous badge instead of hiding it.
  const recheck = async () => {
    if (!url || !key) {
      return
    }

    setIsRechecking(true)

    try {
      const result = await getMusicbrainzStatus(url, entity, true)
      knownStatuses.set(key, result)
      setLoaded({ key, status: result })
    } catch {
      // keep the previous status
    } finally {
      setIsRechecking(false)
    }
  }

  return { status, isRechecking, recheck }
}
