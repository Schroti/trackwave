import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/layout/Layout'
import { ArtistDetail } from './pages/ArtistDetail'
import { Dashboard } from './pages/Dashboard'
import { MyArtists } from './pages/MyArtists'
import { Search } from './pages/Search'
import { useArtistStore } from './store/useArtistStore'
import { useLibraryStore } from './store/useLibraryStore'
import { useSeenReleasesStore } from './store/useSeenReleasesStore'
import { useWantedReleasesStore } from './store/useWantedReleasesStore'
import { Downloads } from './pages/Downloads'
import { Library } from './pages/Library'
import { Settings } from './pages/Settings'
import { Weekly } from './pages/Weekly'

// Imports land in Navidrome while the app is open, so the library list is reloaded on page
// changes and when the tab comes back into focus, at most this often.
const LIBRARY_REFRESH_INTERVAL_MS = 30_000

function App() {
  const { pathname } = useLocation()
  const hydrate = useArtistStore((state) => state.hydrate)
  const hydrateSeenReleases = useSeenReleasesStore((state) => state.hydrate)
  const refreshWantedReleases = useWantedReleasesStore((state) => state.refresh)
  const refreshLibrary = useLibraryStore((state) => state.refresh)

  useEffect(() => {
    void hydrate()
    void hydrateSeenReleases()
    void refreshWantedReleases()
  }, [hydrate, hydrateSeenReleases, refreshWantedReleases])

  useEffect(() => {
    void refreshLibrary(LIBRARY_REFRESH_INTERVAL_MS)
  }, [pathname, refreshLibrary])

  useEffect(() => {
    const handleFocus = () => void refreshLibrary(LIBRARY_REFRESH_INTERVAL_MS)
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [refreshLibrary])

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/weekly" element={<Weekly />} />
        <Route path="/search" element={<Search />} />
        <Route path="/artists" element={<MyArtists />} />
        <Route path="/downloads" element={<Downloads />} />
        <Route path="/library" element={<Library />} />
        <Route path="/artist/:id" element={<ArtistDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

export default App
