import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ACTIVE_SEASON } from '../../config/season'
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
  login: "url('/assets/cap70/login-heroine.webp')",
  register: "url('/assets/cap70/hall-emperor.webp')",
}

export default function AuthLayout({
  children,
  eyebrow,
  art = 'login',
}: AuthLayoutProps) {
  const { t } = useTranslation()
  const isChristmas = ACTIVE_SEASON === 'christmas'

  return (
    <main className={styles.shell} style={{ '--auth-art': artByVariant[art], '--auth-art-position': art === 'register' ? 'center 100%' : 'center 25%' } as CSSProperties}>
      <header className={styles.header}>
        <Link className={styles.homeLink} to="/">
          Voltar para o inicio
        </Link>
      </header>

      <section className={styles.visual} aria-hidden="true">
        {isChristmas && (
          <div className={styles.seasonBadge}>
            <strong>{t.season.christmas.ribbon}</strong>
            <ChristmasCountdown className={styles.seasonCountdown} />
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="auth-page-title">
        <div className={styles.formWrap}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          {children}
        </div>
      </section>
    </main>
  )
}
