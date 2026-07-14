import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Button } from '../components/ui'
import { RoyalIcon, type RoyalIconName } from '../components/icons'
import { BRAND } from '../config/brand'

type ShellNavItem = { label: string; to?: string; href?: string; icon?: RoyalIconName; end?: boolean }
type AppShellProps = { brandHref: string; brandLabel: string; brandShort?: string; children: ReactNode; navItems: ShellNavItem[]; footerLink?: { label: string; to: string }; topbarLabel: string; topbarTitle: string; actions?: ReactNode; errorMessage?: string }

export function AppShell({ actions, brandHref, brandLabel, brandShort = 'GFR', children, errorMessage, footerLink, navItems, topbarLabel, topbarTitle }: AppShellProps) {
  return (
    <div className="panel-shell gfr-app-shell">
      <aside className="panel-sidebar gfr-app-sidebar" aria-label={brandLabel}>
        <Link className="panel-brand gfr-app-brand" to={brandHref}><img src={BRAND.logo} alt="" /><span>{brandShort}</span><strong>{brandLabel}</strong></Link>
        <nav className="panel-nav gfr-app-nav">
          {navItems.map((item) => item.href ? <a className="panel-nav-item gfr-app-nav-item" href={item.href} key={item.label} rel="noopener noreferrer" target="_blank">{item.icon && <RoyalIcon name={item.icon} />}<span>{item.label}</span></a> : <NavLink className="panel-nav-item gfr-app-nav-item" end={item.end} key={item.to ?? item.label} to={item.to ?? '#'}>{item.icon && <RoyalIcon name={item.icon} />}<span>{item.label}</span></NavLink>)}
        </nav>
        {footerLink && <Link className="panel-home-link gfr-app-back" to={footerLink.to}><RoyalIcon name="arrowLeft" />{footerLink.label}</Link>}
      </aside>
      <div className="panel-content-shell">
        <header className="panel-topbar gfr-app-topbar"><div><p className="text-xs font-black uppercase text-[var(--gfr-color-crystal-300)]">{topbarLabel}</p><strong className="text-lg text-[var(--gfr-color-white-soft)]">{topbarTitle}</strong></div>{actions && <div className="flex items-center gap-3">{actions}</div>}</header>
        {errorMessage && <div className="mx-4 mt-4 rounded-lg border border-[rgba(217,74,74,.42)] bg-[rgba(217,74,74,.12)] px-4 py-3 text-sm text-[var(--gfr-color-white-soft)]" role="alert">{errorMessage}</div>}
        {children}
      </div>
    </div>
  )
}
export function ShellLogoutButton({ children, isLoading, onClick }: { children: ReactNode; isLoading?: boolean; onClick: () => void }) { return <Button disabled={isLoading} onClick={onClick} size="sm" type="button" variant="outline">{children}</Button> }
