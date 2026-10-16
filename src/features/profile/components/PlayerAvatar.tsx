import { getAvatarUrl } from '../profileApi'
import styles from './Profile.module.css'

type PlayerAvatarProps = {
  avatarKey?: string | null
  name: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}

function initials(name: string) {
  const clean = name.replace(/\[.*?\]/g, '').trim()
  return (clean.slice(0, 2) || '?').toUpperCase()
}

export default function PlayerAvatar({ avatarKey, className, name, size = 'md' }: PlayerAvatarProps) {
  const url = getAvatarUrl(avatarKey)
  return (
    <span className={`${styles.avatar} ${styles[size]} ${className ?? ''}`} aria-hidden="true">
      {url ? <img src={url} alt="" loading="lazy" /> : initials(name)}
    </span>
  )
}
