import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { CastleSilhouette, LandingActions, Starfield } from '../components/landing'
import Footer from '../components/layout/Footer'
import Header from '../components/layout/Header'
import { BRAND } from '../config/brand'
import { useAuth } from '../contexts/AuthContext'
import HomeDiscordContent from '../features/discord-content/HomeDiscordContent'
import { useTranslation } from '../i18n'
import styles from './LandingPage.module.css'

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
      <Header />
      <section className={styles.hero}>
        <Starfield />
        <CastleSilhouette />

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
      <Footer />
    </main>
  )
}
