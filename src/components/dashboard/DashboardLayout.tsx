import { Link, NavLink, useLocation } from 'react-router-dom'
import { useSeason } from '../seasonal/SeasonProvider'
import { useTranslation } from '../../i18n'
import LanguageSwitcher from '../LanguageSwitcher'
import PlayerAvatar from '../../features/profile/components/PlayerAvatar'
import type { ReactNode } from 'react'
import { useState } from 'react'
import type { AuthUser } from '../../features/auth/types/authTypes'
import DashboardHeader from './DashboardHeader'
import DashboardMobileNav from './DashboardMobileNav'
import DashboardSidebar, { type DashboardNavItem } from './DashboardSidebar'
import { RoyalIcon } from '../icons'
import styles from './DashboardLayout.module.css'

// Mantem o estado ativo dos atalhos quando o jogador abre uma URL alternativa.
const panelAliases: Record<string, string> = {
  '/painel/escala': '/painel/recompensas',
  '/dashboard/rewards': '/painel/recompensas',
  '/dashboard/store': '/painel/loja',
  '/dashboard': '/painel',
}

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
  const royal = useSeason() === 'royal-2027'
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const copy = t.season.newYear
  const destination = (to: string) => panelAliases[pathname] === to ? pathname : to
  const menu = royal ? navItems.map(item => item.to ? { ...item, to: destination(item.to) } : item) : navItems
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)

  return (
    <div className={styles.shell}>
      <DashboardSidebar isLoggingOut={isLoggingOut} navItems={menu} onLogout={onLogout} user={user} />
      <DashboardMobileNav
        isLoggingOut={isLoggingOut}
        isOpen={isMobileNavOpen}
        navItems={menu}
        onClose={() => setIsMobileNavOpen(false)}
        onLogout={onLogout}
        user={user}
      />

      <div className={styles.content}>
        {royal && (
          <div className={styles.royalToolbar}>
            <Link to="/" className={styles.returnLink}><i className="bx bx-home" aria-hidden="true" />{t.panel.homeLink}</Link>
            <Link to="/" className={styles.mobileBrand}><img src="/assets/2027/mark.webp" alt="" />GF ROYAL</Link>
            <LanguageSwitcher />
            <Link to="/painel" className={styles.profileLink}>
              <PlayerAvatar avatarKey={user?.avatarKey} name={user?.name ?? ''} size="md" />
              {user?.name}
            </Link>
            <button className={styles.menuButton} onClick={() => setIsMobileNavOpen(true)} type="button" aria-label={t.panel.menuLabel}>
              <RoyalIcon name="menu" />
            </button>
          </div>
        )}
        <div className={styles.contentInner}>
          {!hideHeader && (
            <DashboardHeader
              onOpenMenu={() => setIsMobileNavOpen(true)}
              subtitle={subtitle}
              title={title}
              user={user}
            />
          )}
          {hideHeader && !royal && (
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
          {royal && (
            <nav className={styles.royalDock} aria-label={t.panel.menuLabel}>
              <NavLink end to={destination('/painel')}><i className="bx bx-home" aria-hidden="true" />{copy.panel}</NavLink>
              <NavLink to={destination('/painel/loja')}><i className="bx bx-cart" aria-hidden="true" />{copy.store}</NavLink>
              {navItems.some(item => item.to === '/painel/recompensas') && (
                <NavLink to={destination('/painel/recompensas')}><i className="bx bx-calendar" aria-hidden="true" />{copy.scale}</NavLink>
              )}
              <button type="button" onClick={() => setIsMobileNavOpen(true)}><i className="bx bx-dots-horizontal-rounded" aria-hidden="true" />
                {t.season.royal2027.more}
              </button>
            </nav>
          )}
        </div>
      </div>
    </div>
  )
}
