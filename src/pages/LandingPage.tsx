import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { LandingActions } from '../components/landing'
import Footer from '../components/layout/Footer'
import { ChristmasCountdown } from '../components/seasonal'
import { BRAND } from '../config/brand'
import { ACTIVE_SEASON, CHRISTMAS_LOGO } from '../config/season'
import { useAuth } from '../contexts/AuthContext'
import HomeDiscordContent from '../features/discord-content/HomeDiscordContent'
import { useTranslation } from '../i18n'
import styles from './LandingPage.module.css'

const isChristmas = ACTIVE_SEASON === 'christmas'
const featureIcons = isChristmas ? ['🎁', '🎄', '❄️'] : ['🐉', '🏰', '💎']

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
        {isChristmas && (
          <svg className={styles.snowDrift} viewBox="0 0 1440 90" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <path className={styles.snowDriftBack} d="M0 52 C120 30 220 44 330 40 S560 18 700 34 S930 52 1060 30 S1300 20 1440 40 V90 H0 Z" />
            <path className={styles.snowDriftFront} d="M0 64 C140 50 260 70 400 58 S640 44 760 60 S1000 74 1140 56 S1340 50 1440 62 V90 H0 Z" />
          </svg>
        )}

        {isChristmas && <img className={styles.seasonLogo} src={CHRISTMAS_LOGO.src} width={CHRISTMAS_LOGO.width} height={CHRISTMAS_LOGO.height} alt="" aria-hidden="true" />}

        <div className={styles.content} aria-labelledby="landing-title">
          <img className={styles.logo} src={BRAND.heroLogo} alt={BRAND.name} />
          <p className={styles.eyebrow}><span className={styles.gem} />{t.home.heroEyebrow}<span className={styles.gem} /></p>
          {/* No Natal a faixa "Natal Royal" e o titulo da pagina, no lugar do CAP 70. */}
          {isChristmas ? (
            <h1 className={styles.ribbon} id="landing-title"><span>{t.season.christmas.ribbon}</span></h1>
          ) : (
            <h1 className={styles.wordmark} id="landing-title">
              <span className={styles.goldText}>CAP </span><span className={styles.iceText}>70</span>
            </h1>
          )}
          <div className={styles.badges}>
            {isChristmas ? (
              <ChristmasCountdown className={styles.countdown} />
            ) : (
              <p className={styles.live}><span className={styles.liveDot} />{t.home.heroPanelKicker}</p>
            )}
          </div>
          <p className={styles.tagline}>{isChristmas ? t.season.christmas.heroSubtitle : t.home.heroSubtitle}</p>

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
