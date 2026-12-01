import { create } from 'zustand'
import {
  addWantedRelease,
  clearCompletedWantedReleases,
  downloadWantedReleases,
  fetchWantedReleases,
  removeWantedRelease,
  retryWantedReleaseImport,
  type BeetsConnectionStatus,
  type DeemixConnectionStatus,
  type WantedReleaseItem,
} from '../services/api'
import type { Release } from '../types'
import { seenKey, useSeenReleasesStore } from './useSeenReleasesStore'

interface WantedReleasesStoreState {
  items: WantedReleaseItem[]
  deemix: DeemixConnectionStatus | null
  beets: BeetsConnectionStatus | null
  isLoaded: boolean
  isDownloading: boolean
  isWanted: (release: Release) => boolean
  // download: also send it to deemix right away (search/link lookup).
  toggleWanted: (release: Release, options?: { download?: boolean }) => Promise<void>
  remove: (release: Release) => Promise<void>
  downloadAll: () => Promise<Array<{ releaseId: string; ok: boolean; error?: string }>>
  clearCompleted: () => Promise<void>
  retryImport: (release: Release, withoutCover?: boolean) => Promise<void>
  refresh: () => Promise<void>
}

function isSameRelease(item: WantedReleaseItem, release: Release): boolean {
  return item.release.provider === release.provider && item.release.id === release.id
}

function toPendingItem(release: Release): WantedReleaseItem {
  return {
    release,
    addedAt: new Date().toISOString(),
    queuedAt: null,
    lastError: null,
    downloadable: release.provider === 'deezer',
    download: null,
    import: null,
  }
}

export const useWantedReleasesStore = create<WantedReleasesStoreState>()((set, get) => ({
  items: [],
  deemix: null,
  beets: null,
  isLoaded: false,
  isDownloading: false,
  isWanted: (release) => get().items.some((item) => isSameRelease(item, release)),
  toggleWanted: async (release, options = {}) => {
    if (get().isWanted(release)) {
      await get().remove(release)
      return
    }

    // Optimistic, rolled back if the server rejects it.
    set((state) => ({ items: [...state.items, toPendingItem(release)] }))

    try {
      await addWantedRelease(release, options.download)
    } catch {
      set((state) => ({ items: state.items.filter((item) => !isSameRelease(item, release)) }))
      return
    }

    // Picking a release for download means it has been reviewed.
    const seenStore = useSeenReleasesStore.getState()

    if (!seenStore.seenKeys[seenKey(release.provider, release.id)]) {
      void seenStore.toggleSeen(release.provider, release.id)
    }

    // Picks up the deemix queue state, which also starts the list's polling.
    if (options.download) {
      void get().refresh()
    }
  },
  remove: async (release) => {
    const previous = get().items
    set({ items: previous.filter((item) => !isSameRelease(item, release)) })

    try {
      await removeWantedRelease(release.id, release.provider)
    } catch {
      set({ items: previous })
    }
  },
  downloadAll: async () => {
    set({ isDownloading: true })

    try {
      return await downloadWantedReleases()
    } finally {
      set({ isDownloading: false })
      await get().refresh()
    }
  },
  clearCompleted: async () => {
    await clearCompletedWantedReleases()
    await get().refresh()
  },
  retryImport: async (release, withoutCover = false) => {
    await retryWantedReleaseImport(release.id, release.provider, withoutCover)
    await get().refresh()
  },
  refresh: async () => {
    try {
      const data = await fetchWantedReleases()
      set({ items: data.items, deemix: data.deemix, beets: data.beets, isLoaded: true })
    } catch {
      // keep the last known list; the page shows the deemix state separately
    }
  },
}))
