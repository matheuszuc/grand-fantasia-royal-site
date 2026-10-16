import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { LandingActions } from '../components/landing'
import Footer from '../components/layout/Footer'
import { BRAND } from '../config/brand'
import { useAuth } from '../contexts/AuthContext'
import HomeDiscordContent from '../features/discord-content/HomeDiscordContent'
import { useTranslation } from '../i18n'
import styles from './LandingPage.module.css'

const featureIcons = ['🐉', '🏰', '💎']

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
        <div className={styles.heroArt} aria-hidden="true" />

        <div className={styles.content} aria-labelledby="landing-title">
          <img className={styles.logo} src={BRAND.heroLogo} alt={BRAND.name} />
          <p className={styles.eyebrow}><span className={styles.gem} />{t.home.heroEyebrow}<span className={styles.gem} /></p>
          <h1 className={styles.wordmark} id="landing-title">
            <span className={styles.goldText}>CAP </span><span className={styles.iceText}>70</span>
          </h1>
          <p className={styles.live}><span className={styles.liveDot} />{t.home.heroPanelKicker}</p>
          <p className={styles.tagline}>{t.home.heroSubtitle}</p>

          <LandingActions isAuthenticated={isAuthenticated} isLoading={isLoading} />
        </div>
      </section>

      <section className={styles.features} aria-labelledby="features-title">
        <p className={styles.sectionKicker}><span className={styles.gem} />{t.home.introEyebrow}</p>
        <h2 className={styles.featuresTitle} id="features-title"><span className={styles.goldText}>{t.home.introTitle}</span></h2>
        <div className={styles.featureGrid}>
          {t.home.introFeatures.map((feature, index) => (
            <article className={styles.featureCard} key={feature.title}>
              <span className={styles.featureIcon} aria-hidden="true">{featureIcons[index] ?? '✦'}</span>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
            </article>
          ))}
        </div>
      </section>

      <HomeDiscordContent />
      <Footer />
    </main>
  )
}
