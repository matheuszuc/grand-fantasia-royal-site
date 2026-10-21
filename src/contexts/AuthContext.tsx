import type { Language } from '../i18n'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import {
  authApi,
  isChallenge,
  type LoginOutcome,
  type RegisterOutcome,
} from '../features/auth/services/authApi'
import type {
  AuthUser,
  LoginFormValues,
  RegisterFormValues,
} from '../features/auth/types/authTypes'
import { ApiError } from '../services/api'

type AuthContextValue = {
  user: AuthUser | null
  isAuthenticated: boolean
  isLoading: boolean
  // Resolves to a user (session started) or a challenge (reCAPTCHA fallback).
  login: (payload: LoginFormValues) => Promise<LoginOutcome>
  register: (payload: RegisterFormValues, lang?: Language) => Promise<RegisterOutcome>
  // Completes a login held behind a reCAPTCHA challenge and starts the session.
  completeLoginFallback: (challengeToken: string, code: string) => Promise<AuthUser>
  logout: () => Promise<void>
  refreshUser: () => Promise<AuthUser | null>
  setUser: Dispatch<SetStateAction<AuthUser | null>>
}

type AuthProviderProps = {
  children: ReactNode
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const refreshUser = useCallback(async () => {
    try {
      const currentUser = await authApi.me()
      setUser(currentUser)
      return currentUser
    } catch (error) {
      setUser(null)

      if (error instanceof ApiError && error.status === 401) {
        return null
      }

      throw error
    }
  }, [])

  useEffect(() => {
    let isMounted = true

    async function loadSession() {
      try {
        const currentUser = await authApi.me()

        if (isMounted) {
          setUser(currentUser)
        }
      } catch {
        if (isMounted) {
          setUser(null)
        }
      } finally {
        if (isMounted) {
          setIsLoading(false)
        }
      }
    }

    loadSession()

    return () => {
      isMounted = false
    }
  }, [])

  const login = useCallback(async (payload: LoginFormValues) => {
    const outcome = await authApi.login(payload)
    // Only a completed login starts a session; a challenge leaves user unset.
    if (!isChallenge(outcome)) {
      setUser(outcome.user)
    }
    return outcome
  }, [])

  const register = useCallback(async (payload: RegisterFormValues, lang?: Language) => {
    return authApi.register(payload, lang)
  }, [])

  const completeLoginFallback = useCallback(
    async (challengeToken: string, code: string) => {
      const loggedUser = await authApi.submitRecaptchaFallback(challengeToken, code, 'login')
      setUser(loggedUser)
      return loggedUser
    },
    [],
  )

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        throw error
      }
    } finally {
      setUser(null)
    }
  }, [])

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      login,
      register,
      completeLoginFallback,
      logout,
      refreshUser,
      setUser,
    }),
    [completeLoginFallback, isLoading, login, logout, refreshUser, register, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }

  return context
}
