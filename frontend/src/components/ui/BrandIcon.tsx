import type { CSSProperties } from 'react'

interface BrandIconProps {
  brand: 'spotify' | 'deezer'
  className?: string
}

// The brand SVGs are white; this tints them with the current text color.
export function BrandIcon({ brand, className = 'h-4 w-4' }: BrandIconProps) {
  return (
    <span
      aria-hidden="true"
      className={`brand-mask shrink-0 ${className}`}
      style={{ '--brand-icon': `url(/icons/${brand}.svg)` } as CSSProperties}
    />
  )
}
