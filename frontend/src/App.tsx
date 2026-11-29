import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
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
import { Settings } from './pages/Settings'

function App() {
  const hydrate = useArtistStore((state) => state.hydrate)
  const hydrateSeenReleases = useSeenReleasesStore((state) => state.hydrate)
  const refreshWantedReleases = useWantedReleasesStore((state) => state.refresh)
  const hydrateLibrary = useLibraryStore((state) => state.hydrate)

  useEffect(() => {
    void hydrate()
    void hydrateSeenReleases()
    void refreshWantedReleases()
    void hydrateLibrary()
  }, [hydrate, hydrateSeenReleases, refreshWantedReleases, hydrateLibrary])

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/search" element={<Search />} />
        <Route path="/artists" element={<MyArtists />} />
        <Route path="/downloads" element={<Downloads />} />
        <Route path="/artist/:id" element={<ArtistDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

export default App
