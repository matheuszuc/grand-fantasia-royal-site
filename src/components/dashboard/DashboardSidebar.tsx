import { useBrandLogo, useSeason } from '../seasonal/SeasonProvider'
import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { BRAND } from '../../config/brand'
import { useTranslation } from '../../i18n'
import { RoyalIcon, type RoyalIconName } from '../icons'
import type { AuthUser } from '../../features/auth/types/authTypes'
import AvatarPicker from '../../features/profile/components/AvatarPicker'
import PlayerAvatar from '../../features/profile/components/PlayerAvatar'
import styles from './DashboardLayout.module.css'

export type DashboardNavItem = {
  label: string
  to?: string
  href?: string
  icon?: RoyalIconName
  iconText?: string
  end?: boolean
}

type DashboardSidebarProps = {
  isLoggingOut: boolean
  navItems: DashboardNavItem[]
  onNavigate?: () => void
  onLogout: () => void
  user: AuthUser | null
}

function NavItemIcon({ item }: { item: DashboardNavItem }) {
  if (item.iconText) {
    return (
      <span className={styles.navUnicodeIcon} aria-hidden="true">
        {item.iconText}
      </span>
    )
  }

  return item.icon ? <RoyalIcon name={item.icon} /> : null
}

export default function DashboardSidebar({
  isLoggingOut,
  navItems,
  onNavigate,
  onLogout,
  user,
}: DashboardSidebarProps) {
  const royal = useSeason() === 'royal-2027'
  const logo = useBrandLogo()
  const { t } = useTranslation()
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false)

  return (
    <aside className={styles.sidebar} aria-label={t.panel.playerArea}>
      <Link className={styles.brand} to="/painel" onClick={onNavigate}>
        <img src={logo} alt={royal ? '' : BRAND.name} />
        {royal && <strong>GF ROYAL</strong>}
      </Link>

      <nav className={styles.nav} aria-label={t.panel.menuLabel}>
        <span className={styles.navLabel}>{t.panel.menuLabel}</span>
        {navItems.map((item) =>
          item.href ? (
            <a
              className={styles.navItem}
              href={item.href}
              key={item.label}
              onClick={onNavigate}
              rel="noopener noreferrer"
              target="_blank"
            >
              <NavItemIcon item={item} />
              <span>{item.label}</span>
            </a>
          ) : (
            <NavLink
              className={({ isActive }) => `${styles.navItem} ${isActive ? styles.navItemActive : ''}`}
              end={item.end}
              key={item.to ?? item.label}
              onClick={onNavigate}
              to={item.to ?? '/painel'}
            >
              <NavItemIcon item={item} />
              <span>{item.label}</span>
            </NavLink>
          ),
        )}
      </nav>

      <div className={styles.sidebarFooter}>
        <button className={styles.userCard} onClick={() => setIsAvatarPickerOpen(true)} title="Trocar avatar" type="button">
          <PlayerAvatar avatarKey={user?.avatarKey} name={user?.name || 'Jogador'} size="md" />
          <div className={styles.userMeta}>
            <strong>{user?.name || t.panel.dashboard.account}</strong>
            <span>Trocar avatar</span>
          </div>
        </button>
        <AvatarPicker onClose={() => setIsAvatarPickerOpen(false)} open={isAvatarPickerOpen} />

        <button className={styles.logoutButton} disabled={isLoggingOut} onClick={onLogout} type="button">
          <RoyalIcon name="lock" />
          <span>{isLoggingOut ? t.panel.loggingOut : t.panel.logout}</span>
        </button>

        <Link className={styles.homeLink} to="/hall-da-fama" onClick={onNavigate}>
          <RoyalIcon name="trophy" />
          <span>{t.nav.hallOfFame}</span>
        </Link>

        <Link className={styles.homeLink} to="/" onClick={onNavigate}>
          <RoyalIcon name="arrowLeft" />
          <span>{t.panel.homeLink}</span>
        </Link>
      </div>
    </aside>
  )
}
