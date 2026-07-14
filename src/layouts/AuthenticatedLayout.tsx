import type { ReactNode } from 'react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { supportDiscordUrl } from '../data/siteLinks'
import { getApiErrorMessage } from '../services/api'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { AppShell, ShellLogoutButton } from './AppShell'

type AuthenticatedLayoutProps = { children: ReactNode }

export default function AuthenticatedLayout({ children }: AuthenticatedLayoutProps) {
  const { logout } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const navItems = [
    { label: t.panel.nav.panel, to: '/painel', icon: 'dashboard' as const, end: true },
    { label: t.panel.nav.store, to: '/painel/loja', icon: 'store' as const },
    { label: t.panel.nav.rewards, to: '/painel/recompensas', icon: 'gift' as const },
    { label: 'Conta', to: '/painel/conta', icon: 'user' as const },
    { label: t.panel.nav.support, href: supportDiscordUrl, icon: 'discord' as const },
  ]
  async function handleLogout() {
    setIsLoggingOut(true); setErrorMessage(undefined)
    try { await logout(); navigate('/login', { replace: true }) } catch (error) { setErrorMessage(getApiErrorMessage(error)) } finally { setIsLoggingOut(false) }
  }
  return <AppShell actions={<><LanguageSwitcher /><ShellLogoutButton isLoading={isLoggingOut} onClick={handleLogout}>{isLoggingOut ? t.panel.loggingOut : t.panel.logout}</ShellLogoutButton></>} brandHref="/painel" brandLabel="Royal" brandShort="GFR" errorMessage={errorMessage} footerLink={{ label: t.panel.homeLink, to: '/' }} navItems={navItems} topbarLabel={t.panel.playerArea} topbarTitle={t.panel.userPanel}>{children}</AppShell>
}
