import { RoyalIcon } from '../icons'
import DashboardSidebar, { type DashboardNavItem } from './DashboardSidebar'
import type { AuthUser } from '../../features/auth/types/authTypes'
import styles from './DashboardLayout.module.css'

type DashboardMobileNavProps = {
  isLoggingOut: boolean
  isOpen: boolean
  navItems: DashboardNavItem[]
  onClose: () => void
  onLogout: () => void
  user: AuthUser | null
}

export default function DashboardMobileNav({
  isLoggingOut,
  isOpen,
  navItems,
  onClose,
  onLogout,
  user,
}: DashboardMobileNavProps) {
  if (!isOpen) return null

  return (
    <>
      <div className={styles.drawerBackdrop} onClick={onClose} role="presentation" />
      <div className={`${styles.drawer} ${isOpen ? styles.drawerOpen : ''}`}>
        <button className={styles.drawerClose} onClick={onClose} type="button" aria-label="Fechar menu">
          <RoyalIcon name="close" />
        </button>
        <DashboardSidebar
          isLoggingOut={isLoggingOut}
          navItems={navItems}
          onNavigate={onClose}
          onLogout={onLogout}
          user={user}
        />
      </div>
    </>
  )
}
