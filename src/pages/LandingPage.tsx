import { Link } from 'react-router-dom'
import { CastleSilhouette, LandingActions, Starfield } from '../components/landing'
import { BRAND } from '../config/brand'
import { useAuth } from '../contexts/AuthContext'
import styles from './LandingPage.module.css'

const landingLinks = [
  { label: 'Loja', to: '/loja' },
  { label: 'Escala', to: '/escala' },
  { label: 'Hall da Fama', to: '/hall-da-fama' },
  { label: 'Wiki Royal', to: '/wiki' },
]

export default function LandingPage() {
  const { isAuthenticated, isLoading } = useAuth()

  return (
    <main className={styles.page}>
      <Starfield />
      <CastleSilhouette />

      <nav className={styles.navbar} aria-label={'Navega\u00e7\u00e3o principal'}>
        {landingLinks.map((link) => (
          <Link to={link.to} key={link.to}>
            {link.label}
          </Link>
        ))}
        {/* Futuro: Passe de Batalha e Login Diario. */}
      </nav>

      <section className={styles.content} aria-labelledby="landing-title">
        <div className={styles.logoRing}>
          <img className={styles.logo} src={BRAND.logo} alt={BRAND.name} />
        </div>

        <h1 className={styles.wordmark} id="landing-title">
          Grand Fantasia
          <span>Royal</span>
        </h1>

        <p className={styles.tagline}>{'Um novo reino aguarda por voc\u00ea.'}</p>

        <LandingActions isAuthenticated={isAuthenticated} isLoading={isLoading} />
      </section>

      <footer className={styles.footer}>{'\u00a9 Grand Fantasia Royal'}</footer>
    </main>
  )
}
