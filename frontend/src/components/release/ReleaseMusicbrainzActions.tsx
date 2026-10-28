import { useLanguage } from '../../contexts/LanguageContext'
import { useMusicbrainzStatus } from '../../hooks/useMusicbrainzStatus'
import type { Release } from '../../types'
import { buildHarmonyReleaseLink } from '../../utils/harmonyLink'
import { buildMusicbrainzReleaseViewLink } from '../../utils/musicbrainzViewLink'
import { CopyMbidButton } from './CopyMbidButton'
import { MusicbrainzLinkButton } from './MusicbrainzLinkButton'
import { MusicbrainzRecheckButton } from './MusicbrainzRecheckButton'

interface ReleaseMusicbrainzActionsProps {
  release: Release
  enabled: boolean
}

// Missing → Harmony link; found by barcode only → MB link marked as unlinked; found → MB link.
// Plus copy-MBID and a cache-bypassing recheck while the release isn't properly linked yet.
export function ReleaseMusicbrainzActions({ release, enabled }: ReleaseMusicbrainzActionsProps) {
  const { t } = useLanguage()
  const { status, isRechecking, recheck } = useMusicbrainzStatus(release.externalUrl, 'release', enabled)
  const isLinked = status?.found === true && status.matchedBy !== 'barcode'

  return (
    <>
      {status?.found === false ? (
        <MusicbrainzLinkButton
          href={buildHarmonyReleaseLink(release)}
          tooltip={t('musicbrainz.missingReleaseTooltip')}
          found={false}
        />
      ) : null}
      {status?.found === true && status.mbid ? (
        <>
          <MusicbrainzLinkButton
            href={buildMusicbrainzReleaseViewLink(status.mbid)}
            tooltip={isLinked ? t('musicbrainz.foundReleaseTooltip') : t('musicbrainz.unlinkedReleaseTooltip')}
            found
            unlinked={!isLinked}
          />
          <CopyMbidButton mbid={status.mbid} />
        </>
      ) : null}
      {status && !isLinked ? (
        <MusicbrainzRecheckButton onRecheck={() => void recheck()} isRechecking={isRechecking} />
      ) : null}
    </>
  )
}
