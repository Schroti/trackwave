interface StatusPillProps {
  dotClass: string
  text: string
  // Pulses the dot, for a live connection.
  live?: boolean
  title?: string
  className?: string
}

export function StatusPill({ dotClass, text, live = false, title, className = '' }: StatusPillProps) {
  return (
    <p
      className={`inline-flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted ${className}`}
      title={title}
    >
      <span className="relative flex h-2 w-2 shrink-0">
        {live ? (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dotClass}`} />
        ) : null}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
      </span>
      {text}
    </p>
  )
}
