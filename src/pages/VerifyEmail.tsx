import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import AuthCard from '../components/auth/AuthCard'
import AuthHeader from '../components/auth/AuthHeader'
import PublicLayout from '../components/layout/PublicLayout'
import Alert from '../components/ui/Alert'
import RoyalButton from '../components/ui/RoyalButton'
import { useAuth } from '../contexts/AuthContext'
import { authApi } from '../features/auth/services/authApi'
import { getLocalizedVerificationError } from '../features/auth/registerErrors'
import type { AuthApiResult } from '../features/auth/types/authTypes'
import { useTranslation } from '../i18n'
import styles from './VerifyEmail.module.css'

type VerifyEmailState = {
  email?: string
  mode?: 'sent'
  pendingRegistration?: boolean
  retryAfterSeconds?: number
}

type VerificationStatus = 'idle' | 'loading' | 'success' | 'error'

const PENDING_EMAIL_KEY = 'gfr.pendingVerificationEmail'

function readStoredEmail() {
  try {
    return window.sessionStorage.getItem(PENDING_EMAIL_KEY) ?? ''
  } catch {
    return ''
  }
}

const verificationRequestsByToken = new Map<string, Promise<AuthApiResult>>()

export default function VerifyEmail() {
  const { t, lang } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  const { email: initialEmail, pendingRegistration, retryAfterSeconds } = (location.state ?? {}) as VerifyEmailState
  const knownEmail = initialEmail ?? user?.email ?? readStoredEmail()
  const [typedEmail, setTypedEmail] = useState('')
  const email = (knownEmail || typedEmail).trim()

  useEffect(() => {
    if (knownEmail) {
      try { window.sessionStorage.setItem(PENDING_EMAIL_KEY, knownEmail) } catch { /* storage unavailable */ }
    }
  }, [knownEmail])
  const token = searchParams.get('token')?.trim() ?? ''
  const activeTokenRef = useRef<string | null>(null)
  const [code, setCode] = useState('')
  const [cooldown, setCooldown] = useState(retryAfterSeconds ?? 0)
  const [isConfirmingCode, setIsConfirmingCode] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [hasResent, setHasResent] = useState(false)
  const [message, setMessage] = useState<string>()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>(
    token ? 'loading' : 'idle',
  )

  useEffect(() => {
    activeTokenRef.current = token || null
    setMessage(undefined)
    setErrorMessage(undefined)

    if (!token) {
      setVerificationStatus('idle')
      setMessage(pendingRegistration
        ? t.register.verification.pendingDescription
        : t.verifyEmail.codeSent)
      return
    }

    setVerificationStatus('loading')

    let isCurrentEffect = true
    let verificationRequest = verificationRequestsByToken.get(token)

    if (!verificationRequest) {
      verificationRequest = authApi.verifyEmail(token)
      verificationRequestsByToken.set(token, verificationRequest)
    }

    verificationRequest
      .then((result) => {
        if (!isCurrentEffect || activeTokenRef.current !== token) {
          return
        }

        if (result.discordRegistrationRequired) navigate('/register/discord', { replace: true, state: { email } })
        setVerificationStatus('success')
        setMessage(t.verifyEmail.emailSuccess)
      })
      .catch(() => {
        if (!isCurrentEffect || activeTokenRef.current !== token) {
          return
        }

        setVerificationStatus('error')
        setErrorMessage(t.verifyEmail.tokenInvalid)
      })
      .finally(() => {
        if (verificationRequestsByToken.get(token) === verificationRequest) {
          verificationRequestsByToken.delete(token)
        }
      })

    return () => {
      isCurrentEffect = false
    }
  }, [navigate, email, pendingRegistration, token, t.register.verification.pendingDescription, t.verifyEmail.codeSent, t.verifyEmail.emailSuccess, t.verifyEmail.tokenInvalid])

  useEffect(() => {
    if (cooldown <= 0) return undefined

    const timer = window.setInterval(() => {
      setCooldown((current) => Math.max(current - 1, 0))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [cooldown])

  async function handleResend() {
    if (isConfirmingCode || isSending || cooldown > 0) return
    if (!email) {
      setErrorMessage(t.verifyEmail.noEmail)
      return
    }

    setIsSending(true)
    setMessage(undefined)
    setErrorMessage(undefined)

    try {
      const result = await authApi.resendVerification(email, lang)
      setHasResent(true)
      setMessage(result.code === 'RATE_LIMITED'
        ? t.register.errors.rateLimit
        : t.register.errors.resendRequested)
      setCooldown(result.retryAfterSeconds ?? 60)
    } catch (error) {
      setErrorMessage(getLocalizedVerificationError(error, t.register.errors))
    } finally {
      setIsSending(false)
    }
  }

  async function handleConfirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSending || isConfirmingCode) return

    if (!email) {
      setErrorMessage(t.verifyEmail.noEmailCode)
      return
    }

    if (!/^\d{6,8}$/.test(code.trim())) {
      setErrorMessage(t.verifyEmail.codeInvalid)
      return
    }

    setIsConfirmingCode(true)
    setMessage(undefined)
    setErrorMessage(undefined)

    try {
      const result = await authApi.verifyEmailCode(email, code.trim())
      if (result.discordRegistrationRequired) navigate('/register/discord', { replace: true, state: { email } })
      setVerificationStatus('success')
      setMessage(t.verifyEmail.emailSuccess)
    } catch (error) {
      setVerificationStatus('error')
      setErrorMessage(getLocalizedVerificationError(error, t.register.errors))
    } finally {
      setIsConfirmingCode(false)
    }
  }

  return (
    <PublicLayout variant="auth">
      <main className="auth-main">
        <AuthCard>
          <AuthHeader
            title={t.verifyEmail.title}
            subtitle={t.verifyEmail.subtitle}
          />

          <div className={styles.content}>
            {verificationStatus === 'loading' && <Alert>{t.verifyEmail.loading}</Alert>}

            {message && <Alert tone="success">{message}</Alert>}
            {errorMessage && <Alert tone="error">{errorMessage}</Alert>}

            {/* Generic on purpose: it never confirms that the e-mail exists. */}
            {verificationStatus !== 'success' && (verificationStatus === 'error' || hasResent) && (
              <div className={styles.resumeActions}>
                <Alert>{t.verifyEmail.resumeHint}</Alert>
                <Link className={`${styles.verifyButton} ${styles.loginButton}`} to="/register">
                  {t.verifyEmail.resumeRegistration}
                </Link>
              </div>
            )}

            {verificationStatus !== 'success' && (
              <form className={styles.codeForm} onSubmit={handleConfirmCode}>
                {!knownEmail && (
                  <div>
                    <label className="auth-label" htmlFor="verification-email">E-mail</label>
                    <input
                      autoComplete="email"
                      className="min-h-12 w-full rounded-lg border border-white/20 bg-white/10 px-4 py-3 text-white outline-2 outline-offset-2 outline-transparent transition placeholder:text-white/35 focus:border-cyan-200"
                      disabled={isConfirmingCode}
                      id="verification-email"
                      onChange={(event) => setTypedEmail(event.target.value)}
                      type="email"
                      value={typedEmail}
                    />
                  </div>
                )}
                <div>
                  <label className="auth-label" htmlFor="verification-code">
                    {t.verifyEmail.codeLabel}
                  </label>
                  <input
                    autoComplete="one-time-code"
                    className={styles.codeInput}
                    disabled={isConfirmingCode}
                    id="verification-code"
                    inputMode="numeric"
                    maxLength={8}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder={t.verifyEmail.codePlaceholder}
                    value={code}
                  />
                </div>

                <RoyalButton
                  aria-busy={isConfirmingCode || undefined}
                  block
                  className={`${styles.verifyButton} ${styles.confirmButton}`}
                  disabled={!email || isConfirmingCode || isSending}
                  isLoading={isConfirmingCode}
                  loadingText={t.verifyEmail.submitting}
                  type="submit"
                >
                  {t.verifyEmail.submit}
                </RoyalButton>
              </form>
            )}

            <div className={styles.actionGrid}>
              <Link className={`${styles.verifyButton} ${styles.loginButton}`} to="/login">
                {t.verifyEmail.backToLogin}
              </Link>
              {verificationStatus !== 'success' && (
                <RoyalButton
                  aria-busy={isSending || undefined}
                  block
                  className={`${styles.verifyButton} ${styles.resendButton}`}
                  disabled={isConfirmingCode || cooldown > 0 || !email}
                  isLoading={isSending}
                  loadingText={t.verifyEmail.resending}
                  onClick={handleResend}
                  type="button"
                  variant="ghost"
                >
                  {cooldown > 0 ? `${t.verifyEmail.resendIn} ${cooldown}s` : t.register.verification.resendCode}
                </RoyalButton>
              )}
            </div>
          </div>
        </AuthCard>
      </main>
    </PublicLayout>
  )
}
