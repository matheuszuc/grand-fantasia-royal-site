import type { ReactNode } from 'react'
import NotFound from '../pages/NotFound'
import { useRewardScale } from '../contexts/RewardScaleContext'
import { useTranslation } from '../i18n'

type RewardScaleRouteProps = {
  children: ReactNode
}

// Enquanto REWARD_SCALE_ENABLED=false a Escala nao existe: bloqueia a rota (404) em
// vez de renderizar a pagina normalmente, mesmo para quem acessa a URL diretamente.
export default function RewardScaleRoute({ children }: RewardScaleRouteProps) {
  const { isEnabled, isLoading } = useRewardScale()
  const { t } = useTranslation()

  if (isLoading) {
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

  if (!isEnabled) {
    return <NotFound />
  }

  return children
}
