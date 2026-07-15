import type { ReactNode } from 'react'
import { useState } from 'react'
import type { AuthUser } from '../../features/auth/types/authTypes'
import DashboardHeader from './DashboardHeader'
import DashboardMobileNav from './DashboardMobileNav'
import DashboardSidebar, { type DashboardNavItem } from './DashboardSidebar'
import { RoyalIcon } from '../icons'
import styles from './DashboardLayout.module.css'

type DashboardLayoutProps = {
  children: ReactNode
  errorMessage?: string
  hideHeader?: boolean
  isLoggingOut: boolean
  navItems: DashboardNavItem[]
  onLogout: () => void
  subtitle?: string
  title: string
  user: AuthUser | null
}

export default function DashboardLayout({
  children,
  errorMessage,
  hideHeader = false,
  isLoggingOut,
  navItems,
  onLogout,
  subtitle,
  title,
  user,
}: DashboardLayoutProps) {
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)

  return (
    <div className={styles.shell}>
      <DashboardSidebar isLoggingOut={isLoggingOut} navItems={navItems} onLogout={onLogout} user={user} />
      <DashboardMobileNav
        isLoggingOut={isLoggingOut}
        isOpen={isMobileNavOpen}
        navItems={navItems}
        onClose={() => setIsMobileNavOpen(false)}
        onLogout={onLogout}
        user={user}
      />

      <div className={styles.content}>
        <div className={styles.contentInner}>
          {!hideHeader && (
            <DashboardHeader
              onOpenMenu={() => setIsMobileNavOpen(true)}
              subtitle={subtitle}
              title={title}
              user={user}
            />
          )}
          {hideHeader && (
            <div className={styles.compactHeader}>
              <button className={styles.menuButton} onClick={() => setIsMobileNavOpen(true)} type="button" aria-label="Abrir menu">
                <RoyalIcon name="menu" />
              </button>
            </div>
          )}
          {errorMessage && (
            <div className={styles.error} role="alert">
              {errorMessage}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  )
}
