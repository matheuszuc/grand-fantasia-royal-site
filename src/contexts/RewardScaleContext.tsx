import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { getRewardScaleStatus } from '../features/rewards/services/rewardsApi'

type RewardScaleContextValue = {
  // Comeca true (nao esconde nada) ate a checagem terminar - evita "piscar" o menu
  // durante o carregamento. isLoading existe para as rotas decidirem se devem
  // aguardar antes de bloquear/renderizar (ver RewardScaleRoute).
  isEnabled: boolean
  isLoading: boolean
}

const RewardScaleContext = createContext<RewardScaleContextValue | undefined>(undefined)

export function RewardScaleProvider({ children }: { children: ReactNode }) {
  const [isEnabled, setIsEnabled] = useState(true)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let isMounted = true

    getRewardScaleStatus()
      .then((response) => {
        if (isMounted) setIsEnabled(response.enabled)
      })
      .catch(() => {
        // Falha ao consultar o status: mantem o padrao (habilitado) para nao
        // esconder a feature por causa de um erro de rede transitorio.
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [])

  const value = useMemo(() => ({ isEnabled, isLoading }), [isEnabled, isLoading])

  return <RewardScaleContext.Provider value={value}>{children}</RewardScaleContext.Provider>
}

export function useRewardScale() {
  const context = useContext(RewardScaleContext)

  if (!context) {
    throw new Error('useRewardScale must be used within RewardScaleProvider')
  }

  return context
}
