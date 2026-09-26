import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Loading } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'

type PublicOnlyRouteProps = {
  children: ReactNode
}

export default function PublicOnlyRoute({ children }: PublicOnlyRouteProps) {
  const { isAuthenticated, isLoading, user } = useAuth()

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--gfr-gradient-page)] text-[var(--gfr-color-white-soft)]">
        <Loading />
      </div>
    )
  }

  if (isAuthenticated) {
    return <Navigate replace to={user?.role === 'REWARD_OPERATOR' ? '/operador/recarga-manual' : '/painel'} />
  }

  return children
}
