import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useWikiPublic } from '../../contexts/WikiPublicContext'
import { useTranslation } from '../../i18n'
import LanguageSwitcher from '../LanguageSwitcher'
import { AppearanceButton } from './SeasonProvider'

export default function NewYearHeader() {
  const { isEnabled } = useWikiPublic()
  const { isAuthenticated } = useAuth()
  const { t } = useTranslation()
  const { hash, pathname } = useLocation()
  const copy = t.season.newYear
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <header className="gfr-public-header ny-header" onKeyDown={e => { if (e.key === 'Escape') close() }}>
      <Link to="/" className="ny-brand" aria-label="GF Royal" onClick={close}>
        <img src="/assets/2027/mark.webp" alt="" width="160" height="80" /> GF ROYAL
      </Link>
      <nav id="ny-links" className={open ? 'open' : ''} aria-label={copy.menu} onClick={close}>
        <Link to="/" aria-current={!hash && pathname === '/' ? 'location' : undefined}>{t.nav.home}</Link>
        <Link to="/#noticias" aria-current={hash === '#noticias' ? 'location' : undefined}>{copy.news}</Link>
        <NavLink to="/loja">{copy.store}</NavLink>
        <NavLink to="/painel/escala">{copy.scale}</NavLink>
        <NavLink to="/hall-da-fama">{t.nav.hallOfFame}</NavLink>
        {isEnabled && <NavLink to="/wiki">Wiki</NavLink>}
        <Link to="/#videos">{copy.videos}</Link>
        <NavLink to="/download">{t.nav.download}</NavLink>
      </nav>
      <div className="ny-tools">
        <LanguageSwitcher />
        <AppearanceButton darkLabel={copy.dark} lightLabel={copy.light} />
        <Link to={isAuthenticated ? '/painel' : '/login'} className="ny-button" onClick={close}>
          <i className="bx bx-user" aria-hidden="true" />{isAuthenticated ? copy.panel : copy.login}
        </Link>
        <button type="button" className="ny-menu" onClick={() => setOpen(!open)} aria-controls="ny-links"
          aria-expanded={open} aria-label={copy.menu}>
          <i className={open ? 'bx bx-x' : 'bx bx-menu'} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
