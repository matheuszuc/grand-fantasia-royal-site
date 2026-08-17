import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CastleSilhouette, LandingActions, Starfield } from '../components/landing'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { BRAND } from '../config/brand'
import { useAuth } from '../contexts/AuthContext'
import HomeDiscordContent from '../features/discord-content/HomeDiscordContent'
import { useTranslation } from '../i18n'
import styles from './LandingPage.module.css'

const landingLinks = [
  { label: 'Loja', to: '/loja' },
  { label: 'Escala', to: '/escala' },
  { label: 'Hall da Fama', to: '/hall-da-fama' },
  { label: 'Download', to: '/download' },
  { label: 'Wiki Royal', to: '/wiki' },
]

export default function LandingPage() {
  const { isAuthenticated, isLoading } = useAuth()
  const { t } = useTranslation()
  const location = useLocation()

  useEffect(() => {
    if (!location.hash) return
    const target = document.getElementById(location.hash.slice(1))
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [location.hash])

  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <Starfield />
        <CastleSilhouette />

        <nav className={styles.navbar} aria-label={'Navega\u00e7\u00e3o principal'}>
          {landingLinks.map((link) => (
            <Link to={link.to} key={link.to}>{link.label}</Link>
          ))}
          <a href="#noticias">{t.home.newsTitle}</a>
          <a href="#videos">{t.home.videosTitle}</a>
          <LanguageSwitcher className={styles.languageSwitcher} />
        </nav>

        <div className={styles.content} aria-labelledby="landing-title">
          <div className={styles.logoRing}>
            <img className={styles.logo} src={BRAND.logo} alt={BRAND.name} />
          </div>

          <h1 className={styles.wordmark} id="landing-title">GF Royal</h1>

          <p className={styles.tagline}>{t.home.heroSubtitle}</p>

          <LandingActions isAuthenticated={isAuthenticated} isLoading={isLoading} />
        </div>
      </section>

      <HomeDiscordContent />
      <footer className={styles.footer}>{`\u00a9 ${BRAND.name}`}</footer>
    </main>
  )
}
