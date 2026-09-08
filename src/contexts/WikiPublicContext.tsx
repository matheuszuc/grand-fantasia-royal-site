import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { apiRequest } from '../services/api'
const getWikiPublicStatus = () => apiRequest<{ enabled: boolean }>('/api/codex/status')

type WikiPublicContextValue = {
  isEnabled: boolean
  isLoading: boolean
}

const WikiPublicContext = createContext<WikiPublicContextValue | undefined>(undefined)

export function WikiPublicProvider({ children }: { children: ReactNode }) {
  const [isEnabled, setIsEnabled] = useState(false)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let isMounted = true

    getWikiPublicStatus()
      .then((response) => {
        if (isMounted) setIsEnabled(response.enabled)
      })
      .catch(() => {
        // Fail closed when the visibility status is unavailable.
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [])

  const value = useMemo(() => ({ isEnabled, isLoading }), [isEnabled, isLoading])

  return <WikiPublicContext.Provider value={value}>{children}</WikiPublicContext.Provider>
}

export function useWikiPublic() {
  const context = useContext(WikiPublicContext)

  if (!context) {
    throw new Error('useWikiPublic must be used within WikiPublicProvider')
  }

  return context
}
