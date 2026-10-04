import type { ReactNode } from 'react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { getApiErrorMessage } from '../services/api'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { AppShell, ShellLogoutButton } from './AppShell'
import { BRAND } from '../config/brand'

type AdminLayoutProps = { children: ReactNode }

export default function AdminLayout({ children }: AdminLayoutProps) {
  const { logout, user } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const navItems = [
    { label: t.admin.baseLink, to: '/admin', icon: 'shield' as const, end: true },
    { label: t.admin.usersLink, to: '/admin/users', icon: 'users' as const },
    { label: 'Recarga manual', to: '/gestao/recarga-manual', icon: 'receipt' as const },
    { label: 'Trocar e-mail da conta', to: '/gestao/trocar-email', icon: 'mail' as const },
    { label: t.admin.ordersLink, to: '/admin/orders', icon: 'receipt' as const },
    { label: t.admin.gameDeliveriesLink, to: '/admin/game-deliveries', icon: 'package' as const },
    { label: t.admin.auditLogsLink, to: '/admin/audit-logs', icon: 'history' as const },
    { label: t.admin.championsLink, to: '/admin/champions', icon: 'trophy' as const },
  ]
  async function handleLogout() {
    setIsLoggingOut(true); setErrorMessage(undefined)
    try { await logout(); navigate('/login', { replace: true }) } catch (error) { setErrorMessage(getApiErrorMessage(error)) } finally { setIsLoggingOut(false) }
  }
  return <AppShell actions={<><span className="admin-user-name">{user?.name}</span><LanguageSwitcher /><ShellLogoutButton isLoading={isLoggingOut} onClick={handleLogout}>{isLoggingOut ? t.admin.signingOut : t.admin.signOut}</ShellLogoutButton></>} brandHref="/admin" brandLabel={BRAND.name} brandShort="ADMIN" errorMessage={errorMessage} footerLink={{ label: t.admin.playerPanelLink, to: '/painel' }} mobileNavigationLabel={t.admin.menuLabel} navItems={navItems} topbarLabel={t.admin.administrationLabel} topbarTitle={t.admin.panelTitle}>{children}</AppShell>
}
