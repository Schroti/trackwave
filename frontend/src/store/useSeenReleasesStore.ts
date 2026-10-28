import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { fetchSeenReleases, setReleaseSeen, type MusicProvider } from '../services/api'

export function seenKey(provider: MusicProvider, releaseId: string): string {
  return `${provider}:${releaseId}`
}

interface SeenReleasesStoreState {
  seenKeys: Record<string, true>
  // Per-browser view preference, so this is the only part that gets persisted locally.
  hideSeen: boolean
  isSeen: (provider: MusicProvider, releaseId: string) => boolean
  toggleSeen: (provider: MusicProvider, releaseId: string) => Promise<void>
  setHideSeen: (hideSeen: boolean) => void
  hydrate: () => Promise<void>
}

function withKey(seenKeys: Record<string, true>, key: string, seen: boolean): Record<string, true> {
  const next = { ...seenKeys }

  if (seen) {
    next[key] = true
  } else {
    delete next[key]
  }

  return next
}

export const useSeenReleasesStore = create<SeenReleasesStoreState>()(
  persist(
    (set, get) => ({
      seenKeys: {},
      hideSeen: false,
      isSeen: (provider, releaseId) => Boolean(get().seenKeys[seenKey(provider, releaseId)]),
      toggleSeen: async (provider, releaseId) => {
        const key = seenKey(provider, releaseId)
        const nextSeen = !get().seenKeys[key]

        // Optimistic, so the card reacts immediately; rolled back if the server rejects it.
        set((state) => ({ seenKeys: withKey(state.seenKeys, key, nextSeen) }))

        try {
          await setReleaseSeen(releaseId, provider, nextSeen)
        } catch {
          set((state) => ({ seenKeys: withKey(state.seenKeys, key, !nextSeen) }))
        }
      },
      setHideSeen: (hideSeen) => set({ hideSeen }),
      hydrate: async () => {
        try {
          const seen = await fetchSeenReleases()
          set({
            seenKeys: Object.fromEntries(seen.map((entry) => [seenKey(entry.provider, entry.releaseId), true as const])),
          })
        } catch {
          // keep whatever is in memory; seen markers are a convenience, not critical
        }
      },
    }),
    {
      name: 'trackwave-seen-releases',
      partialize: (state) => ({ hideSeen: state.hideSeen }),
    },
  ),
)
