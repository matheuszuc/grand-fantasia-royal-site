import { useEffect, useState } from 'react'

type IconState = 'png' | 'jpg' | 'fallback'

function getInitials(name: string, id: number) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')

  return initials || String(id).slice(0, 2)
}

type CodexItemIconProps = {
  iconName: string
  id: number
  name: string
  className?: string
  fallbackClassName?: string
}

// Icons live in /icons/<IconFilename>.png (converted from the game's .dds files
// by scripts/convert-dds-icons.mjs). Falls back to .jpg, then to initials.
export default function CodexItemIcon({ iconName, id, name, className, fallbackClassName }: CodexItemIconProps) {
  const [iconState, setIconState] = useState<IconState>('png')

  useEffect(() => {
    setIconState(iconName ? 'png' : 'fallback')
  }, [iconName])

  if (iconState === 'fallback') {
    return <span className={fallbackClassName}>{getInitials(name, id)}</span>
  }

  const extension = iconState === 'png' ? 'png' : 'jpg'

  return (
    <img
      alt=""
      className={className}
      onError={() => setIconState(iconState === 'png' ? 'jpg' : 'fallback')}
      src={`/icons/${encodeURIComponent(iconName ?? '')}.${extension}`}
    />
  )
}
