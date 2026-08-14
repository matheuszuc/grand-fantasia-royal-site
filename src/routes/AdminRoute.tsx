import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { adminApi } from '../features/admin/services/adminApi'
import { useTranslation } from '../i18n'
import { ApiError } from '../services/api'

type AdminRouteProps = {
  children: ReactNode
}

export default function AdminRoute({ children }: AdminRouteProps) {
  const { t } = useTranslation()
  const location = useLocation()
  const [access, setAccess] = useState<'checking' | 'allowed' | 'unauthenticated' | 'forbidden' | 'failed'>('checking')

  useEffect(() => {
    let active = true
    setAccess('checking')

    adminApi.me()
      .then(() => {
        if (active) setAccess('allowed')
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof ApiError && error.status === 401) {
          setAccess('unauthenticated')
          return
        }
        if (error instanceof ApiError && error.status === 403) {
          setAccess('forbidden')
          return
        }
        setAccess('failed')
      })

    return () => {
      active = false
    }
  }, [location.pathname])

  if (access === 'checking' || access === 'failed') {
    return (
      <div className="panel-shell">
        <main className="panel-main">
          <div className="panel-state" role={access === 'failed' ? 'alert' : 'status'}>
            {access === 'failed' ? t.admin.accessDenied : t.admin.validating}
          </div>
        </main>
      </div>
    )
  }

  if (access === 'unauthenticated') {
    return <Navigate replace state={{ from: location }} to="/login" />
  }

  if (access === 'forbidden') {
    return <Navigate replace to="/painel" />
  }

  return children
}
