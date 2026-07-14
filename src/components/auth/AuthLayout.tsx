import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BRAND } from '../../config/brand'
import styles from './AuthLayout.module.css'

type AuthLayoutProps = {
  children: ReactNode
  eyebrow: string
  title: string
  subtitle: string
}

export default function AuthLayout({
  children,
  eyebrow,
  title,
  subtitle,
}: AuthLayoutProps) {
  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} to="/" aria-label={`Voltar para o inicio - ${BRAND.name}`}>
          <img src={BRAND.logo} alt="" />
          <span>{BRAND.name}</span>
        </Link>
        <Link className={styles.homeLink} to="/">
          Voltar para o inicio
        </Link>
      </header>

      <section className={styles.visual} aria-hidden="true">
        <div className={styles.visualCopy}>
          <img src={BRAND.logo} alt="" />
          <p>{BRAND.name}</p>
          <h2>{title}</h2>
          <span>{subtitle}</span>
          <i />
        </div>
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
