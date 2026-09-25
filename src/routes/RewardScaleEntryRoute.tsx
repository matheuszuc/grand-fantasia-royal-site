import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useRewardScale } from '../contexts/RewardScaleContext'
import { useTranslation } from '../i18n'
import { PRIVATE_REWARD_SCALE_PATH, rewardScaleEntryDecision } from '../utils/rewardScaleNav'

type RewardScaleEntryRouteProps = {
  children: ReactNode
}

// Public /escala: never renders the private Scale itself. A signed-in user with the
// feature enabled is sent to /painel/escala, which stays behind ProtectedRoute and
// RewardScaleRoute; everyone else sees the public fallback (children).
export default function RewardScaleEntryRoute({ children }: RewardScaleEntryRouteProps) {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth()
  const { isEnabled, isLoading: isScaleLoading } = useRewardScale()
  const { t } = useTranslation()
  const decision = rewardScaleEntryDecision({ isAuthenticated, isAuthLoading, isEnabled, isScaleLoading })

  if (decision === 'loading') {
    return (
      <div className="panel-shell">
        <main className="panel-main">
          <div className="panel-state" role="status">
            {t.panel.validating}
          </div>
        </main>
      </div>
    )
  }

  if (decision === 'redirect') {
    return <Navigate to={PRIVATE_REWARD_SCALE_PATH} replace />
  }

  return children
}
