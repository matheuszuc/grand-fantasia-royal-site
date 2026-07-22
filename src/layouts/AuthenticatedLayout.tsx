import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { DashboardLayout, type DashboardNavItem } from '../components/dashboard'
import { BRAND } from '../config/brand'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { registerDailyLoginVisitOnce } from '../features/daily-login/dailyLoginApi'
import { getApiErrorMessage } from '../services/api'

type AuthenticatedLayoutProps = {
  children: ReactNode
  hideHeader?: boolean
  subtitle?: string
  title?: string
}

export default function AuthenticatedLayout({ children, hideHeader = false, subtitle, title }: AuthenticatedLayoutProps) {
  const { logout, user } = useAuth()
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const navItems = useMemo<DashboardNavItem[]>(
    () => [
      { label: t.panel.nav.panel, to: '/painel', icon: 'dashboard', end: true },
      { label: t.panel.nav.store, to: '/painel/loja', icon: 'store' },
      { label: t.panel.nav.rewards, to: '/painel/recompensas', icon: 'gift' },
      { label: t.panel.nav.dailyLogin, to: '/painel/login-diario', iconText: '\u25f7' },
      { label: t.panel.nav.battlePass, to: '/painel/passe-de-batalha', icon: 'trophy' },
      { label: t.panel.nav.security, to: '/painel/seguranca', iconText: '\uD83D\uDD12' },
      { label: t.panel.nav.wiki, to: '/wiki', iconText: '\uD83D\uDCD6' },
      { label: t.panel.nav.support, href: BRAND.discord, icon: 'discord' },
    ],
    [t],
  )

  const routeCopy = useMemo<Record<string, { title: string; subtitle: string }>>(
    () => ({
      '/painel': {
        title: t.panel.dashboard.title,
        subtitle: t.panel.dashboard.subtitle,
      },
      '/dashboard': {
        title: t.panel.dashboard.title,
        subtitle: t.panel.dashboard.subtitle,
      },
      '/painel/loja': {
        title: t.store.kicker,
        subtitle: t.store.subtitle,
      },
      '/dashboard/store': {
        title: t.store.kicker,
        subtitle: t.store.subtitle,
      },
      '/painel/recompensas': {
        title: t.rewards.scaleTitle,
        subtitle: t.rewards.publicSubtitle,
      },
      '/painel/escala': {
        title: t.rewards.scaleTitle,
        subtitle: t.rewards.publicSubtitle,
      },
      '/dashboard/rewards': {
        title: t.rewards.scaleTitle,
        subtitle: t.rewards.publicSubtitle,
      },
      '/painel/login-diario': {
        title: t.dailyLogin.title,
        subtitle: t.dailyLogin.layoutSubtitle,
      },
      '/painel/passe-de-batalha': {
        title: t.battlePass.title,
        subtitle: t.battlePass.layoutSubtitle,
      },
      '/painel/seguranca': {
        title: t.changePassword.title,
        subtitle: t.changePassword.subtitle,
      },
    }),
    [t],
  )

  const copy = useMemo(() => routeCopy[location.pathname] ?? routeCopy['/painel'], [location.pathname, routeCopy])

  useEffect(() => {
    if (!user) return

    registerDailyLoginVisitOnce(user.id).catch((error) => {
      console.warn('daily login visit registration failed', error)
    })
  }, [user])

  async function handleLogout() {
    setIsLoggingOut(true)
    setErrorMessage(undefined)

    try {
      await logout()
      navigate('/', { replace: true })
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error))
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <DashboardLayout
      errorMessage={errorMessage}
      hideHeader={hideHeader}
      isLoggingOut={isLoggingOut}
      navItems={navItems}
      onLogout={handleLogout}
      subtitle={subtitle ?? copy.subtitle}
      title={title ?? copy.title}
      user={user}
    >
      {children}
    </DashboardLayout>
  )
}
