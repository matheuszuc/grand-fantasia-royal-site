import { Link } from 'react-router-dom'
import { BRAND } from '../../config/brand'
import { RoyalIcon } from '../icons'
import styles from '../../pages/LandingPage.module.css'

type LandingActionsProps = {
  isAuthenticated: boolean
  isLoading: boolean
}

export default function LandingActions({ isAuthenticated, isLoading }: LandingActionsProps) {
  const primaryLabel = isAuthenticated ? 'Painel' : 'Login'
  const primaryTo = isAuthenticated ? '/painel' : '/login'

  return (
    <div className={styles.actions} aria-label="Ações principais">
      {isLoading ? (
        <span className={styles.primaryAction} aria-busy="true" aria-disabled="true">
          Carregando
        </span>
      ) : (
        <Link className={styles.primaryAction} to={primaryTo}>
          {primaryLabel}
        </Link>
      )}
      <a className={styles.discordAction} href={BRAND.discord} target="_blank" rel="noopener noreferrer">
        <RoyalIcon name="discord" />
        Discord
      </a>
    </div>
  )
}
