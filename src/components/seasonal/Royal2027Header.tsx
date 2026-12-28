import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useRewardScale } from '../../contexts/RewardScaleContext'
import { useWikiPublic } from '../../contexts/WikiPublicContext'
import { useTranslation } from '../../i18n'
import LanguageSwitcher from '../LanguageSwitcher'

export default function Royal2027Header() {
  const { isEnabled } = useWikiPublic()
  const { isEnabled: scaleEnabled, isLoading } = useRewardScale()
  const { isAuthenticated } = useAuth()
  const { t, lang } = useTranslation()
  const { hash, pathname } = useLocation()
  const copy = t.season.newYear
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  // O painel tem sua propria barra e navegacao lateral.
  if (/^\/(painel|dashboard|admin|gestao)(\/|$)/.test(pathname)) return null

  return (
    <header className="gfr-public-header r27-header" onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
      <Link to="/" className="r27-brand" aria-label="GF Royal" onClick={close}>
        <img src="/assets/2027/mark.webp" alt="" width="160" height="80" />
        <span>GF ROYAL</span>
      </Link>

      <nav id="r27-links" className={open ? 'open' : ''} aria-label={copy.menu} onClick={close}>
        <Link to="/" aria-current={!hash && pathname === '/' ? 'location' : undefined}>{lang === 'pt-BR' ? 'Início' : t.nav.home}</Link>
        <NavLink to="/loja">{copy.store}</NavLink>
        {!isLoading && scaleEnabled && <NavLink to="/painel/escala">{copy.scale}</NavLink>}
        <NavLink to="/hall-da-fama">{t.nav.hallOfFame}</NavLink>
        <NavLink to="/download">{t.nav.download}</NavLink>
        {isEnabled && <NavLink to="/wiki">Wiki Royal</NavLink>}
        <Link to="/#noticias" aria-current={hash === '#noticias' ? 'location' : undefined}>{copy.news}</Link>
        <Link className="r27-menu-account" to={isAuthenticated ? '/painel' : '/login'}>
          {isAuthenticated ? copy.panel : copy.login}
        </Link>
      </nav>

      <div className="r27-tools">
        <LanguageSwitcher />
        <Link to={isAuthenticated ? '/painel' : '/login'} className="r27-nav-cta" onClick={close}>
          <i className="bx bx-user" aria-hidden="true" />
          <span>{isAuthenticated ? copy.panel : copy.login}</span>
        </Link>
        <button
          type="button"
          className="r27-menu-toggle"
          onClick={() => setOpen(!open)}
          aria-controls="r27-links"
          aria-expanded={open}
          aria-label={copy.menu}
        >
          <i className={open ? 'bx bx-x' : 'bx bx-menu'} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
