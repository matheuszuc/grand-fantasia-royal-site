import { Link } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import styles from './ContextBackLink.module.css'

type ContextBackLinkProps = {
  className?: string
}

export default function ContextBackLink({ className }: ContextBackLinkProps) {
  const { isAuthenticated } = useAuth()

  return (
    <Link className={`${styles.link} ${className ?? ''}`} to={isAuthenticated ? '/painel' : '/'}>
      {isAuthenticated ? '\u2190 Voltar ao Painel' : '\u2190 Voltar ao in\u00edcio'}
    </Link>
  )
}
