import type { ReactNode } from 'react'
import styles from './AuthForm.module.css'

type AuthAlertProps = {
  children: ReactNode
  tone?: 'error' | 'success' | 'info'
}

const icons = {
  error: '!',
  success: 'OK',
  info: 'i',
} as const

export default function AuthAlert({ children, tone = 'info' }: AuthAlertProps) {
  return (
    <div className={`${styles.alert} ${styles[`alert_${tone}`]}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span aria-hidden="true">{icons[tone]}</span>
      <p>{children}</p>
    </div>
  )
}
