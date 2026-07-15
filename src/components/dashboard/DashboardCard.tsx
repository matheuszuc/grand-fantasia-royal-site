import type { ReactNode } from 'react'
import styles from './DashboardLayout.module.css'

type DashboardCardProps = {
  accent?: 'gold' | 'crystal'
  children: ReactNode
  className?: string
  kicker?: string
  title?: string
}

export default function DashboardCard({ accent, children, className, kicker, title }: DashboardCardProps) {
  return (
    <article className={`${styles.card} ${className ?? ''}`} data-accent={accent}>
      <div className={styles.cardBody}>
        {kicker && <p className={styles.cardKicker}>{kicker}</p>}
        {title && <h2 className={styles.cardTitle}>{title}</h2>}
        {children}
      </div>
    </article>
  )
}
