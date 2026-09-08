import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useWikiPublic } from '../contexts/WikiPublicContext'
import { Loading } from '../components/ui'

export default function WikiPublicRoute({ children }: { children: ReactNode }) {
  const { isEnabled, isLoading } = useWikiPublic()
  if (isLoading) return <Loading />
  if (!isEnabled) return <Navigate to="/" replace />
  return children
}
