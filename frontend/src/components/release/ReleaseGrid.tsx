import type { Release } from '../../types'
import { isRecentRelease } from '../../utils/releaseRecency'
import { ReleaseCard } from './ReleaseCard'

interface ReleaseGridProps {
  releases: Release[]
}

const gridClasses = 'grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'

export function ReleaseGrid({ releases }: ReleaseGridProps) {
  return (
    <div className={gridClasses}>
      {releases.map((release) => (
        <ReleaseCard
          key={`${release.artistId}-${release.id}`}
          release={release}
          checkMusicbrainz={isRecentRelease(release)}
        />
      ))}
    </div>
  )
}

export function ReleaseGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className={gridClasses} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="card p-3">
          <div className="skeleton aspect-square w-full rounded-xl" />
          <div className="skeleton mt-4 h-4 w-3/4 rounded-full" />
          <div className="skeleton mt-2 h-3 w-1/2 rounded-full" />
          <div className="mt-4 flex gap-1.5 border-t border-line pt-3">
            <div className="skeleton h-8 w-8 rounded-lg" />
            <div className="skeleton h-8 w-8 rounded-lg" />
            <div className="skeleton ml-auto h-8 w-8 rounded-lg" />
            <div className="skeleton h-8 w-8 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  )
}
