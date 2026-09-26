import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'

export default function RewardOperatorRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return <div className="panel-shell"><main className="panel-main"><div className="panel-state">Validando acesso...</div></main></div>
  }

  if (!user) {
    return <Navigate replace state={{ from: location }} to="/login" />
  }

  if (user.role !== 'ADMIN' && user.role !== 'REWARD_OPERATOR') {
    return <Navigate replace to="/painel" />
  }

  return children
}
