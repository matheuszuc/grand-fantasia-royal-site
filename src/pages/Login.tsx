import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthField from '../components/auth/AuthField'
import AuthPasswordField from '../components/auth/AuthPasswordField'
import RecaptchaChallengeForm from '../components/auth/RecaptchaChallengeForm'
import { executeRecaptcha, isRecaptchaRequired } from '../components/auth/recaptchaV3'
import Header from '../components/layout/Header'
import Alert from '../components/ui/Alert'
import { RoyalButton, Seal } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { loginSchema } from '../features/auth/schemas/loginSchema'
import { authApi, isChallenge } from '../features/auth/services/authApi'
import type { AuthChallenge, LoginFormValues } from '../features/auth/types/authTypes'
import { ApiError, getApiErrorMessage } from '../services/api'

type LoginLocationState = {
  from?: {
    pathname?: string
  }
}

export default function Login() {
  const { login, completeLoginFallback } = useAuth()
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isResendingVerification, setIsResendingVerification] = useState(false)
  const [resendMessage, setResendMessage] = useState<string>()
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>()
  const [verificationCode, setVerificationCode] = useState('')
  const [isVerifyingCode, setIsVerifyingCode] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  // reCAPTCHA intermediate-score fallback: the login is held until the e-mailed
  // code is confirmed. lastValues lets "restart" redo the original login.
  const [challenge, setChallenge] = useState<AuthChallenge>()
  const [lastValues, setLastValues] = useState<LoginFormValues>()
  const [challengeError, setChallengeError] = useState<string>()
  const [isSubmittingChallenge, setIsSubmittingChallenge] = useState(false)
  const [isRestartingChallenge, setIsRestartingChallenge] = useState(false)
  // Visual-only preference (no backend field yet); kept controlled for the UI.
  const [keepConnected, setKeepConnected] = useState(true)

  useEffect(() => {
    if (resendCooldown <= 0) {
      return undefined
    }

    const timer = window.setInterval(() => {
      setResendCooldown((current) => Math.max(current - 1, 0))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [resendCooldown])
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  })

  function getRedirectTarget() {
    return ((location.state as LoginLocationState | null)?.from?.pathname) ?? '/painel'
  }

  // Core login attempt, shared by the form submit and the challenge "restart".
  // Either navigates to the app, shows the reCAPTCHA challenge, or surfaces an
  // error (dropping back to the form so the alert is visible).
  async function runLogin(values: LoginFormValues) {
    setErrorMessage(undefined)
    setResendMessage(undefined)
    setUnverifiedEmail(undefined)
    setVerificationCode('')
    setChallengeError(undefined)
    setLastValues(values)

    let recaptchaToken: string | undefined
    if (isRecaptchaRequired()) {
      try {
        recaptchaToken = await executeRecaptcha('login')
      } catch {
        setChallenge(undefined)
        setErrorMessage(t.auth.recaptchaRequired)
        return
      }
    }

    try {
      const outcome = await login({ ...values, recaptchaToken })

      if (isChallenge(outcome)) {
        setChallenge(outcome.challenge)
        return
      }

      navigate(getRedirectTarget(), { replace: true })
    } catch (error) {
      setChallenge(undefined)

      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(values.email)
      }

      setErrorMessage(getApiErrorMessage(error))
    }
  }

  async function onSubmit(values: LoginFormValues) {
    await runLogin(values)
  }

  async function handleChallengeSubmit(code: string) {
    if (!challenge) {
      return
    }

    setIsSubmittingChallenge(true)
    setChallengeError(undefined)

    try {
      await completeLoginFallback(challenge.challengeToken, code)
      navigate(getRedirectTarget(), { replace: true })
    } catch {
      // The backend returns a generic code for wrong/expired/exhausted; the
      // component already handles expiry locally via the countdown.
      setChallengeError(t.recaptchaChallenge.invalidCode)
    } finally {
      setIsSubmittingChallenge(false)
    }
  }

  async function handleChallengeRestart() {
    if (!lastValues || isRestartingChallenge) {
      return
    }

    setIsRestartingChallenge(true)

    try {
      await runLogin(lastValues)
    } finally {
      setIsRestartingChallenge(false)
    }
  }

  async function handleVerifyCode() {
    if (!unverifiedEmail) {
      return
    }

    const code = verificationCode.trim()

    if (!/^\d{6,8}$/.test(code)) {
      setResendMessage(undefined)
      setErrorMessage(t.login.verifyCodeError)
      return
    }

    setIsVerifyingCode(true)
    setResendMessage(undefined)
    setErrorMessage(undefined)

    try {
      await authApi.verifyEmailCode(unverifiedEmail, code)
      // E-mail confirmed: hide the verification area and let the user sign in again.
      setUnverifiedEmail(undefined)
      setVerificationCode('')
      setResendMessage(t.login.verifyCodeSuccess)
    } catch {
      setErrorMessage(t.login.verifyCodeError)
    } finally {
      setIsVerifyingCode(false)
    }
  }

  async function handleResendVerification() {
    // Block parallel requests and clicks during the cooldown window so rapid
    // clicking can never fire more than one request.
    if (!unverifiedEmail || isResendingVerification || resendCooldown > 0) {
      return
    }

    setIsResendingVerification(true)
    setResendMessage(undefined)
    setErrorMessage(undefined)

    try {
      await authApi.resendVerification(unverifiedEmail)
      setResendMessage(t.login.resendSuccess)
      setResendCooldown(60)
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error))
    } finally {
      setIsResendingVerification(false)
    }
  }

  return (
    <div className="gfr">
      <div className="starfield" />
      <Header />
      <div className="auth-shell">
        <div className="auth-card">
          {challenge ? (
            <RecaptchaChallengeForm
              errorMessage={challengeError}
              expiresAt={challenge.expiresAt}
              isRestarting={isRestartingChallenge}
              isSubmitting={isSubmittingChallenge}
              maskedEmail={challenge.maskedEmail}
              onRestart={handleChallengeRestart}
              onSubmit={handleChallengeSubmit}
            />
          ) : (
            <>
              <div className="auth-crest">
                <Seal symbol="✦" size={56} markSize={20} />
              </div>
              <h1>{t.login.title}</h1>
              <p className="auth-sub">{t.login.subtitle}</p>

              <form onSubmit={handleSubmit(onSubmit)} noValidate>
                {errorMessage && (
                  <div style={{ marginBottom: 18 }}>
                    <Alert tone="error">{errorMessage}</Alert>
                  </div>
                )}
                {resendMessage && (
                  <div style={{ marginBottom: 18 }}>
                    <Alert tone="success">{resendMessage}</Alert>
                  </div>
                )}

                <AuthField
                  autoComplete="email"
                  error={errors.email?.message}
                  id="email"
                  label={t.auth.email}
                  placeholder={t.auth.emailPlaceholder}
                  type="email"
                  {...register('email')}
                />

                <AuthPasswordField
                  autoComplete="current-password"
                  error={errors.password?.message}
                  id="password"
                  label={t.auth.password}
                  placeholder={t.auth.passwordPlaceholder}
                  {...register('password')}
                />

                <div className="field-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={keepConnected}
                      onChange={(event) => setKeepConnected(event.target.checked)}
                    />
                    Manter conectado
                  </label>
                  <Link to="/forgot-password">{t.login.forgotPassword}</Link>
                </div>

                <RoyalButton block isLoading={isSubmitting} loadingText={t.login.submitting} type="submit">
                  {t.login.submit}
                </RoyalButton>

                {unverifiedEmail && (
                  <div style={{ marginTop: 18 }} className="field-group">
                    <p style={{ fontSize: 13, color: 'var(--parchment-dim)', marginBottom: 10 }}>
                      {t.login.verifyCodeInstruction}
                    </p>
                    <label htmlFor="login-verification-code">{t.login.verifyCodeLabel}</label>
                    <input
                      autoComplete="one-time-code"
                      className="gfr-input mono"
                      style={{ textAlign: 'center', letterSpacing: '0.24em', fontSize: 18 }}
                      disabled={isVerifyingCode}
                      id="login-verification-code"
                      inputMode="numeric"
                      maxLength={8}
                      onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                      placeholder="000000"
                      value={verificationCode}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
                      <RoyalButton
                        block
                        disabled={isVerifyingCode || !verificationCode.trim()}
                        isLoading={isVerifyingCode}
                        loadingText={t.login.verifyCodeSubmitting}
                        onClick={handleVerifyCode}
                        type="button"
                      >
                        {t.login.verifyCodeButton}
                      </RoyalButton>
                      <RoyalButton
                        block
                        variant="ghost"
                        disabled={isResendingVerification || resendCooldown > 0}
                        isLoading={isResendingVerification}
                        loadingText={t.login.resending}
                        onClick={handleResendVerification}
                        type="button"
                      >
                        {resendCooldown > 0 ? `${t.login.resendIn} ${resendCooldown}s` : t.login.resendEmail}
                      </RoyalButton>
                    </div>
                  </div>
                )}

                <div className="auth-divider">
                  <div className="line" />
                  <span>ou</span>
                  <div className="line" />
                </div>

                <p className="auth-footer">
                  {t.login.noAccount} <Link to="/register">{t.login.signUp}</Link>
                </p>

                <p className="auth-legal">
                  Ao entrar, você concorda com os <Link to="/terms">Termos de Uso</Link> e a{' '}
                  <Link to="/privacy">Política de Privacidade</Link> do Reino.
                </p>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
