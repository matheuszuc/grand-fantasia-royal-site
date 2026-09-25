import { useAuth } from '../../contexts/AuthContext'
import { useRewardScale } from '../../contexts/RewardScaleContext'
import { useWikiPublic } from '../../contexts/WikiPublicContext'
import { rewardScaleHref } from '../../utils/rewardScaleNav'
import { withOptionalItem } from '../../utils/navItems'
import { NavLink } from 'react-router-dom'
import { useTranslation } from '../../i18n'
import LanguageSwitcher from '../LanguageSwitcher'

export default function Header() {
  const { isEnabled } = useWikiPublic()
  const { t } = useTranslation()
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth()
  const { isEnabled: isRewardScaleEnabled, isLoading: isScaleLoading } = useRewardScale()
  const links = [
    { label: 'Loja', to: '/loja' },
    { label: 'Escala', to: rewardScaleHref({ isAuthenticated, isAuthLoading, isEnabled: isRewardScaleEnabled, isScaleLoading }) },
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
    </header>
  )
}
