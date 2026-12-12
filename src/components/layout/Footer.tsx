import { useBrandLogo } from '../seasonal/SeasonProvider'
import { Link } from 'react-router-dom'
import { supportDiscordUrl } from '../../data/siteLinks'
import { BRAND } from '../../config/brand'
import { RoyalIcon } from '../icons'

export default function Footer() {
  const logo = useBrandLogo()
  return (
    <footer className="gfr-footer">
      <div className="gfr-footer-inner">
        <div>
          <Link className="gfr-footer-brand" to="/"><img className="gfr-brand-logo" src={logo} alt="" /><span>{BRAND.name}</span></Link>
          <p>Portal oficial para sua jornada MMORPG.</p>
        </div>
        <nav className="gfr-footer-nav" aria-label="Links institucionais">
          <Link to="/download">Download</Link>
          <Link to="/hall-da-fama">Hall da Fama</Link>
          <Link to="/termos">Termos de Uso</Link>
          <Link to="/privacidade">Política de Privacidade</Link>
          <a href={supportDiscordUrl} rel="noopener noreferrer" target="_blank"><RoyalIcon name="discord" size="sm" />Discord</a>
        </nav>
      </div>
    </footer>
  )
}
