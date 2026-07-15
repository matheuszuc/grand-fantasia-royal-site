import styles from './DashboardLayout.module.css'

export type StatusBadgeTone =
  | 'active'
  | 'verified'
  | 'pending'
  | 'blocked'
  | 'available'
  | 'claimed'
  | 'error'
  | 'neutral'

const toneClass: Record<StatusBadgeTone, string> = {
  active: styles.badgeActive,
  verified: styles.badgeVerified,
  pending: styles.badgePending,
  blocked: styles.badgeBlocked,
  available: styles.badgeAvailable,
  claimed: styles.badgeClaimed,
  error: styles.badgeError,
  neutral: styles.badgeNeutral,
}

export default function StatusBadge({ children, tone = 'neutral' }: { children: string; tone?: StatusBadgeTone }) {
  return <span className={`${styles.badge} ${toneClass[tone]}`}>{children}</span>
}
