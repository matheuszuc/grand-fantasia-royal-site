import NewYearHeader from '../seasonal/NewYearHeader'
import { useSeason } from '../seasonal/SeasonProvider'
import { useWikiPublic } from '../../contexts/WikiPublicContext'
import { withOptionalItem } from '../../utils/navItems'
import { NavLink } from 'react-router-dom'
import { useTranslation } from '../../i18n'
import LanguageSwitcher from '../LanguageSwitcher'
import { Garland } from '../seasonal'

export default function Header() {
  const { isEnabled } = useWikiPublic()
  const { t } = useTranslation()
  if (useSeason() === 'new-year') return <NewYearHeader />
  const links = [
    { label: 'Loja', to: '/loja' },
    { label: 'Escala', to: '/painel/escala' },
    { label: t.nav.hallOfFame, to: '/hall-da-fama' },
    { label: t.nav.download, to: '/download' },
    ...withOptionalItem(isEnabled, { label: 'Wiki Royal', to: '/wiki' }),
    { label: t.home.newsTitle, to: '/#noticias' },
    { label: t.home.videosTitle, to: '/#videos' },
  ]

  return (
    <header className="gfr-public-header">
      <nav className="gfr-public-navigation" aria-label="Navegação principal">
        {links.map((link) => <NavLink className="gfr-public-link" key={link.to} to={link.to}>{link.label}</NavLink>)}
        <LanguageSwitcher className="gfr-public-language-switcher" />
      </nav>
      <Garland />
    </header>
  )
}
