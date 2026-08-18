import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useTranslation } from '../../i18n'
import { supportDiscordUrl } from '../../data/siteLinks'
import { BRAND } from '../../config/brand'
import LanguageSwitcher from '../LanguageSwitcher'
import { IconButton, RoyalIcon } from '../icons'

const publicNavItems = (t: ReturnType<typeof useTranslation>['t']) => [
  { label: 'Loja', to: '/loja' },
  { label: 'Escala', to: '/escala' },
  { label: t.nav.hallOfFame, to: '/hall-da-fama' },
  { label: t.nav.download, to: '/download' },
  { label: 'Wiki Royal', to: '/wiki' },
  { label: t.home.newsTitle, to: '/#noticias' },
  { label: t.home.videosTitle, to: '/#videos' },
]

export default function Header() {
  const { isAuthenticated, isLoading, user } = useAuth()
  const { t } = useTranslation()
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [isUserOpen, setIsUserOpen] = useState(false)
  const showGuestLinks = !isLoading && !isAuthenticated
  const publicNav = publicNavItems(t).map((item) => <NavLink className="gfr-header-link" key={item.label} onClick={() => setIsDrawerOpen(false)} to={item.to}>{item.label}</NavLink>)

  return (
    <header className="gfr-header">
      <div className="gfr-header-inner">
        <Link to="/" className="gfr-brand" aria-label={`Ir para a página inicial ${BRAND.name}`}>
          <img className="gfr-brand-logo" src={BRAND.logo} alt="" />
          <span className="gfr-brand-text">{BRAND.name}</span>
        </Link>
        <nav aria-label="Menu principal" className="gfr-header-nav">
          {publicNav}
          <a className="gfr-header-link" href={supportDiscordUrl} rel="noopener noreferrer" target="_blank">{t.nav.discord}</a>
        </nav>
        <div className="gfr-header-actions">
          <LanguageSwitcher />
          {showGuestLinks && <><NavLink className="gfr-header-link gfr-header-login" to="/login">{t.nav.login}</NavLink><NavLink className="gfr-header-register" to="/register">{t.nav.register}</NavLink></>}
          {!isLoading && isAuthenticated && (
            <div className="gfr-user-menu">
              <button aria-expanded={isUserOpen} className="gfr-user-button" onClick={() => setIsUserOpen((value) => !value)} type="button">
                <RoyalIcon name="user" /><span>{user?.name || t.nav.dashboard}</span><RoyalIcon name="chevronDown" size="sm" />
              </button>
              {isUserOpen && <div className="gfr-user-dropdown"><NavLink onClick={() => setIsUserOpen(false)} to="/painel">{t.nav.dashboard}</NavLink></div>}
            </div>
          )}
          <IconButton className="gfr-menu-button" icon="menu" label="Abrir menu" onClick={() => setIsDrawerOpen(true)} />
        </div>
      </div>
      {isDrawerOpen && (
        <div className="gfr-mobile-drawer" role="dialog" aria-modal="true" aria-label="Menu mobile">
          <div className="gfr-mobile-panel">
            <div className="gfr-mobile-head"><span className="gfr-brand-text">{BRAND.name}</span><IconButton icon="close" label="Fechar menu" onClick={() => setIsDrawerOpen(false)} /></div>
            <nav className="gfr-mobile-nav" aria-label="Menu mobile principal">
              {publicNav}
              <a href={supportDiscordUrl} rel="noopener noreferrer" target="_blank">{t.nav.discord}</a>
              {showGuestLinks && <><NavLink onClick={() => setIsDrawerOpen(false)} to="/login">{t.nav.login}</NavLink><NavLink onClick={() => setIsDrawerOpen(false)} to="/register">{t.nav.register}</NavLink></>}
              {!isLoading && isAuthenticated && <NavLink onClick={() => setIsDrawerOpen(false)} to="/painel">{user?.name || t.nav.dashboard}</NavLink>}
            </nav>
          </div>
          <button className="gfr-mobile-backdrop" aria-label="Fechar menu" onClick={() => setIsDrawerOpen(false)} type="button" />
        </div>
      )}
    </header>
  )
}
