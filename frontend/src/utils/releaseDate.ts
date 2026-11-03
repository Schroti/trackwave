import type { Release } from '../types'

export function toReleaseDate(releaseDate: string, precision: Release['releaseDatePrecision']): Date {
  const normalized =
    precision === 'year' ? `${releaseDate}-01-01` : precision === 'month' ? `${releaseDate}-01` : releaseDate
  const [yearRaw, monthRaw, dayRaw] = normalized.split('-')
  const year = Number(yearRaw)
  const month = Number(monthRaw)
  const day = Number(dayRaw)

  return new Date(Date.UTC(year, month - 1, day))
}

// Formats in the UI locale and only shows as much of the date as the provider knows.
export function formatReleaseDate(release: Pick<Release, 'releaseDate' | 'releaseDatePrecision'>, locale: string): string {
  const options: Intl.DateTimeFormatOptions =
    release.releaseDatePrecision === 'year'
      ? { year: 'numeric' }
      : release.releaseDatePrecision === 'month'
        ? { month: 'short', year: 'numeric' }
        : { day: 'numeric', month: 'short', year: 'numeric' }

  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
    toReleaseDate(release.releaseDate, release.releaseDatePrecision),
  )
}
