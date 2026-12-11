import { Fireworks } from '../seasonal/Fireworks'
import { useSeason } from '../seasonal/SeasonProvider'
import type { AuthUser } from '../../features/auth/types/authTypes'
import { useTranslation } from '../../i18n'
import { ChristmasCountdown } from '../seasonal'
import { RoyalIcon } from '../icons'
import PlayerAvatar from '../../features/profile/components/PlayerAvatar'
import StatusBadge from './StatusBadge'
import styles from './DashboardLayout.module.css'

type DashboardHeaderProps = {
  onOpenMenu: () => void
  subtitle?: string
  title: string
  user: AuthUser | null
}

function accountTone(user: AuthUser | null) {
  if (!user) return 'neutral'
  if (user.status !== 'active') return 'blocked'
  return user.emailVerified ? 'active' : 'pending'
}

function accountLabel(user: AuthUser | null, copy: { sessionAuthenticated: string; blocked: string; active: string; pending: string }) {
  if (!user) return copy.sessionAuthenticated
  if (user.status !== 'active') return copy.blocked
  return user.emailVerified ? copy.active : copy.pending
}

export default function DashboardHeader({ onOpenMenu, subtitle, title, user }: DashboardHeaderProps) {
  const season = useSeason()
  const { t } = useTranslation()

  return (
    <header className={styles.header}>
      <Fireworks />
      <div className={styles.headerContent}>
        <button className={styles.menuButton} onClick={onOpenMenu} type="button" aria-label={t.panel.menuLabel}>
          <RoyalIcon name="menu" />
        </button>

        <div className={styles.titleGroup}>
          <p>{t.panel.dashboardTitle}</p>
          <h1>{title}</h1>
          {subtitle && <span>{subtitle}</span>}
          {season === 'christmas' && <ChristmasCountdown className={styles.seasonCountdown} />}
        </div>

        <div className={styles.accountPill} aria-label={t.panel.dashboard.account}>
          <PlayerAvatar avatarKey={user?.avatarKey} className={styles.accountAvatar} name={user?.name || 'Jogador'} size="lg" />
          <span>{user?.email ?? t.panel.sessionAuthenticated}</span>
          <strong>{user?.name || t.panel.dashboard.account}</strong>
          <div className={styles.badges}>
            <StatusBadge tone={accountTone(user)}>{accountLabel(user, t.panel)}</StatusBadge>
            <StatusBadge tone={user?.emailVerified ? 'verified' : 'pending'}>
              {user?.emailVerified ? t.panel.verified : t.panel.emailPending}
            </StatusBadge>
          </div>
        </div>
      </div>
    </header>
  )
}
