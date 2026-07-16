import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../../contexts/AuthContext'
import { ApiError, getApiErrorMessage } from '../../../services/api'

export function useAdminQuery<T>(loader: () => Promise<T>, dependencies: readonly unknown[]) {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)

  const retry = useCallback(() => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    setIsLoading(true)
    setError(undefined)

    loader()
      .then((response) => { if (active) setData(response) })
      .catch((requestError: unknown) => {
        if (!active) return
        setData(undefined)
        if (requestError instanceof ApiError && requestError.status === 401) {
          setUser(null)
          navigate('/login', { replace: true })
          return
        }
        if (requestError instanceof ApiError && requestError.status === 403) {
          navigate('/painel', { replace: true })
          return
        }
        setError(getApiErrorMessage(requestError))
      })
      .finally(() => { if (active) setIsLoading(false) })

    return () => { active = false }
    // Dependencies are supplied by each page and intentionally expanded here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, reloadKey, navigate, setUser])

  return { data, error, isLoading, retry }
}
