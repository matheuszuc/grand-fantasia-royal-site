import { Fireworks } from '../components/seasonal/Fireworks'
import { useBrandLogo } from '../components/seasonal/SeasonProvider'
import { useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Button } from '../components/ui'
import { RoyalIcon, type RoyalIconName } from '../components/icons'

type ShellNavItem = { label: string; to?: string; href?: string; icon?: RoyalIconName; end?: boolean }
type AppShellProps = { brandHref: string; brandLabel: string; brandShort?: string; children: ReactNode; navItems: ShellNavItem[]; footerLink?: { label: string; to: string }; topbarLabel: string; topbarTitle: string; actions?: ReactNode; errorMessage?: string; mobileNavigationLabel?: string }

export function AppShell({ actions, brandHref, brandLabel, brandShort = 'GFR', children, errorMessage, footerLink, navItems, topbarLabel, topbarTitle, mobileNavigationLabel }: AppShellProps) {
  const logo = useBrandLogo()
  const [isNavigationOpen, setIsNavigationOpen] = useState(false)
  return <div className={`panel-shell gfr-app-shell ${mobileNavigationLabel ? 'gfr-app-shell--drawer' : ''}`}>
    {mobileNavigationLabel && isNavigationOpen && <button aria-label={mobileNavigationLabel} className="gfr-app-sidebar-backdrop" onClick={() => setIsNavigationOpen(false)} type="button" />}
    <aside className={`panel-sidebar gfr-app-sidebar ${isNavigationOpen ? 'is-open' : ''}`} aria-label={brandLabel}>
      <Link className="panel-brand gfr-app-brand" to={brandHref}><img className="gfr-app-brand-logo" src={logo} alt="" /><div className="gfr-app-brand-copy"><strong className="gfr-app-brand-title">{brandLabel}</strong><div className="gfr-app-brand-meta"><small className="gfr-app-brand-subtitle">{topbarTitle}</small><span className="gfr-app-brand-badge">{brandShort}</span></div></div></Link>
      <nav className="panel-nav gfr-app-nav">
        {navItems.map((item) => item.href ? <a className="panel-nav-item gfr-app-nav-item" href={item.href} key={item.label} rel="noopener noreferrer" target="_blank">{item.icon && <RoyalIcon name={item.icon} />}<span>{item.label}</span></a> : <NavLink className="panel-nav-item gfr-app-nav-item" end={item.end} key={item.to ?? item.label} onClick={() => setIsNavigationOpen(false)} to={item.to ?? '#'}>{item.icon && <RoyalIcon name={item.icon} />}<span>{item.label}</span></NavLink>)}
      </nav>
      {footerLink && <Link className="panel-home-link gfr-app-back" to={footerLink.to}><RoyalIcon name="arrowLeft" />{footerLink.label}</Link>}
    </aside>
    <div className="panel-content-shell">
      <header className="panel-topbar gfr-app-topbar">
        <Fireworks />
        <div className="gfr-app-topbar-title">{mobileNavigationLabel && <button aria-label={mobileNavigationLabel} className="admin-icon-button gfr-app-menu-button" onClick={() => setIsNavigationOpen(true)} type="button"><RoyalIcon name="menu" /></button>}<div><p className="text-xs font-black uppercase text-(--gfr-color-crystal-300)">{topbarLabel}</p><strong className="text-lg text-(--gfr-color-white-soft)">{topbarTitle}</strong></div></div>{actions && <div className="gfr-app-actions">{actions}</div>}</header>
      {errorMessage && <div className="mx-4 mt-4 rounded-lg border border-[rgba(217,74,74,.42)] bg-[rgba(217,74,74,.12)] px-4 py-3 text-sm text-(--gfr-color-white-soft)" role="alert">{errorMessage}</div>}
      {children}
    </div>
  </div>
}

export function ShellLogoutButton({ children, isLoading, onClick }: { children: ReactNode; isLoading?: boolean; onClick: () => void }) { return <Button disabled={isLoading} onClick={onClick} size="sm" type="button" variant="outline">{children}</Button> }
