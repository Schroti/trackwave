import { useState, type ReactNode } from 'react'

interface ArtworkProps {
  src?: string
  alt: string
  fallback: ReactNode
  className?: string
}

// Image with a themed placeholder that stays visible while loading and when the image is missing or broken.
export function Artwork(props: ArtworkProps) {
  return <ArtworkImage key={props.src ?? ''} {...props} />
}

function ArtworkImage({ src, alt, fallback, className = '' }: ArtworkProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(src ? 'loading' : 'error')

  return (
    <div className={`artwork-placeholder relative overflow-hidden ${className}`}>
      {status !== 'loaded' ? (
        <div className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
          {fallback}
        </div>
      ) : null}
      {src && status !== 'error' ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          ref={(image) => {
            // Cached images can finish loading before React attaches onLoad.
            if (image?.complete && image.naturalWidth > 0) {
              setStatus('loaded')
            }
          }}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
          className={`relative h-full w-full object-cover transition-opacity duration-300 ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : null}
    </div>
  )
}
