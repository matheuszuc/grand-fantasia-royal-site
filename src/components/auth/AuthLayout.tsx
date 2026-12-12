import { useSeason } from '../seasonal/SeasonProvider'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CHRISTMAS_LOGO } from '../../config/season'
import { useTranslation } from '../../i18n'
import { ChristmasCountdown } from '../seasonal'
import styles from './AuthLayout.module.css'

type AuthLayoutProps = {
  children: ReactNode
  eyebrow: string
  // Mantidos por compatibilidade: a coluna da arte (CAP 70) nao exibe texto.
  title?: string
  subtitle?: string
  art?: 'login' | 'register'
}

const artByVariant = {
  login: { image: "url('/assets/2027/saphael.webp')", position: '4% center' },
  register: { image: "url('/assets/2027/saphael.webp')", position: '98% center' },
}

// Artes da temporada de Natal (public/assets/christmas).
const christmasArtByVariant = {
  login: { image: "url('/assets/christmas/natal-tree.webp')", position: '38% center' },
  register: { image: "url('/assets/christmas/natal-castle.webp')", position: '34% center' },
}

export default function AuthLayout({
  children,
  eyebrow,
  art = 'login',
}: AuthLayoutProps) {
  const { t } = useTranslation()
  const isChristmas = useSeason() === 'christmas'
  const artwork = (isChristmas ? christmasArtByVariant : artByVariant)[art]

  return (
    <main className={styles.shell} style={{ '--auth-art': artwork.image, '--auth-art-position': artwork.position } as CSSProperties}>
      <header className={styles.header}>
        <Link className={styles.homeLink} to="/">
          Voltar para o inicio
        </Link>
      </header>

      <section className={styles.visual} aria-hidden="true">
        {isChristmas && (
          <div className={styles.seasonBadge}>
            <img className={styles.seasonLogo} src={CHRISTMAS_LOGO.src} width={CHRISTMAS_LOGO.width} height={CHRISTMAS_LOGO.height} alt="" />
            <strong>{t.season.christmas.ribbon}</strong>
            <ChristmasCountdown className={styles.seasonCountdown} />
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="auth-page-title">
        {isChristmas && <img className={styles.seasonMobileLogo} src={CHRISTMAS_LOGO.src} width={CHRISTMAS_LOGO.width} height={CHRISTMAS_LOGO.height} alt="" aria-hidden="true" />}
        <div className={styles.formWrap} data-snowfall-exclusion="">
          <p className={styles.eyebrow}>{eyebrow}</p>
          {children}
        </div>
      </section>
    </main>
  )
}
