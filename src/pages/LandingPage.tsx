import { CastleSilhouette, LandingActions, Starfield } from '../components/landing'
import { BRAND } from '../config/brand'
import { useAuth } from '../contexts/AuthContext'
import styles from './LandingPage.module.css'

export default function LandingPage() {
  const { isAuthenticated, isLoading } = useAuth()

  return (
    <main className={styles.page}>
      <Starfield />
      <CastleSilhouette />

      <section className={styles.content} aria-labelledby="landing-title">
        <div className={styles.logoRing}>
          <img className={styles.logo} src={BRAND.logo} alt={BRAND.name} />
        </div>

        <h1 className={styles.wordmark} id="landing-title">
          Grand Fantasia
          <span>Royal</span>
        </h1>

        <p className={styles.tagline}>Um novo reino aguarda por você.</p>

        <LandingActions isAuthenticated={isAuthenticated} isLoading={isLoading} />
      </section>

      <footer className={styles.footer}>© Grand Fantasia Royal</footer>
    </main>
  )
}
