import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  AuthAlert,
  AuthField,
  AuthLayout,
  AuthPasswordField,
  RecaptchaChallengeForm,
} from '../components/auth'
import formStyles from '../components/auth/AuthForm.module.css'
import RecaptchaV2, { isRecaptchaV2Required, type RecaptchaV2Handle } from '../components/auth/RecaptchaV2'
import { RoyalButton } from '../components/ui'
import { useSeason } from '../components/seasonal/SeasonProvider'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { loginSchema } from '../features/auth/schemas/loginSchema'
import { authApi, isChallenge } from '../features/auth/services/authApi'
import { getLocalizedRegisterErrorCode, getLocalizedVerificationError } from '../features/auth/registerErrors'
import type { AuthChallenge, LoginFormValues } from '../features/auth/types/authTypes'
import { ApiError, getApiErrorMessage } from '../services/api'

type LoginLocationState = {
  from?: {
    pathname?: string
  }
}

export default function Login() {
  const royal = useSeason() === 'royal-2027'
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
  const [challenge, setChallenge] = useState<AuthChallenge>()
  const [lastValues, setLastValues] = useState<LoginFormValues>()
  const [challengeError, setChallengeError] = useState<string>()
  const [isSubmittingChallenge, setIsSubmittingChallenge] = useState(false)
  const [isRestartingChallenge, setIsRestartingChallenge] = useState(false)
  const [isSubmittingRecaptcha, setIsSubmittingRecaptcha] = useState(false)
  const [recaptchaToken, setRecaptchaToken] = useState<string>()
  const recaptchaRef = useRef<RecaptchaV2Handle>(null)
  const submissionInFlightRef = useRef(false)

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
      rememberMe: false,
    },
  })

  function getRedirectTarget() {
    return ((location.state as LoginLocationState | null)?.from?.pathname)
      ?? '/painel'
  }

  async function runLogin(values: LoginFormValues) {
    if (submissionInFlightRef.current) return
    submissionInFlightRef.current = true
    setIsSubmittingRecaptcha(true)
    setErrorMessage(undefined)
    setResendMessage(undefined)
    setUnverifiedEmail(undefined)
    setVerificationCode('')
    setChallengeError(undefined)
    setLastValues(values)

    try {
      if (isRecaptchaV2Required() && !recaptchaToken) {
        setErrorMessage(getLocalizedRegisterErrorCode('RECAPTCHA_EXECUTION_FAILED', t.register.errors))
        return
      }

      // O token nunca e reutilizado: o widget e resetado apos qualquer erro ou
      // nova tentativa, forcando um novo checkbox antes do proximo envio.
      const outcome = await login({ ...values, recaptchaToken })

      if (isChallenge(outcome)) {
        setChallenge(outcome.challenge)
        return
      }

      navigate(getRedirectTarget(), { replace: true })
    } catch (error) {
      setChallenge(undefined)
      recaptchaRef.current?.reset()

      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(values.email)
      }

      setErrorMessage(getApiErrorMessage(error))
    } finally {
      submissionInFlightRef.current = false
      setIsSubmittingRecaptcha(false)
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
    if (!unverifiedEmail || isVerifyingCode || isResendingVerification) {
      return
    }

    const code = verificationCode.trim()

    if (!/^\d{6,8}$/.test(code)) {
      setResendMessage(undefined)
      setErrorMessage(t.verifyEmail.codeInvalid)
      return
    }

    setIsVerifyingCode(true)
    setResendMessage(undefined)
    setErrorMessage(undefined)

    try {
      await authApi.verifyEmailCode(unverifiedEmail, code)
      setUnverifiedEmail(undefined)
      setVerificationCode('')
      setResendMessage(t.login.verifyCodeSuccess)
    } catch (error) {
      setErrorMessage(getLocalizedVerificationError(error, t.register.errors))
    } finally {
      setIsVerifyingCode(false)
    }
  }

  async function handleResendVerification() {
    if (!unverifiedEmail || isVerifyingCode || isResendingVerification || resendCooldown > 0) {
      return
    }

    setIsResendingVerification(true)
    setResendMessage(undefined)
    setErrorMessage(undefined)

    try {
      const result = await authApi.resendVerification(unverifiedEmail)
      setResendMessage(t.register.errors.resendRequested)
      setResendCooldown(result.retryAfterSeconds ?? 60)
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error))
    } finally {
      setIsResendingVerification(false)
    }
  }

  return (
    <AuthLayout
      eyebrow={royal ? 'Bem-vindo de volta' : 'Acesso ao painel'}
      title="Seu reino continua esperando por você."
      subtitle="Entre em sua conta e retorne à aventura."
    >
      {challenge ? (
        <div className={formStyles.challengeShell}>
          <RecaptchaChallengeForm
            errorMessage={challengeError}
            expiresAt={challenge.expiresAt}
            isRestarting={isRestartingChallenge}
            isSubmitting={isSubmittingChallenge}
            maskedEmail={challenge.maskedEmail}
            onRestart={handleChallengeRestart}
            onSubmit={handleChallengeSubmit}
          />
        </div>
      ) : (
        <>
          <h1 className={formStyles.title} id="auth-page-title">
            {royal ? 'Entre na sua conta' : 'Bem-vindo de volta'}
          </h1>
          {!royal && <p className={formStyles.description}>Entre com seus dados para acessar o seu painel.</p>}

          <form className={formStyles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
            {errorMessage && <AuthAlert tone="error">{errorMessage}</AuthAlert>}
            {resendMessage && <AuthAlert tone="success">{resendMessage}</AuthAlert>}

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

            <div className={formStyles.row}>
              <label>
                <input
                  type="checkbox"
                  {...register('rememberMe')}
                />
                Manter conectado
              </label>
              <Link to="/forgot-password">{t.login.forgotPassword}</Link>
            </div>

            {isRecaptchaV2Required() && (
              <RecaptchaV2 ref={recaptchaRef} onChange={setRecaptchaToken} />
            )}

            <RoyalButton
              block
              className={formStyles.submitButton}
              disabled={isRecaptchaV2Required() && !recaptchaToken}
              isLoading={isSubmitting || isSubmittingRecaptcha}
              loadingText={t.login.submitting}
              type="submit"
            >
              Entrar
            </RoyalButton>

            {unverifiedEmail && (
              <div className={formStyles.verificationBox}>
                <p>{t.login.verifyCodeInstruction}</p>
                <label htmlFor="login-verification-code">{t.login.verifyCodeLabel}</label>
                <input
                  autoComplete="one-time-code"
                  className={formStyles.verificationInput}
                  disabled={isVerifyingCode}
                  id="login-verification-code"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void handleVerifyCode()
                    }
                  }}
                  inputMode="numeric"
                  maxLength={8}
                  onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="000000"
                  value={verificationCode}
                />
                <div className={formStyles.stack}>
                  <RoyalButton
                    block
                    className={formStyles.submitButton}
                    disabled={isVerifyingCode || isResendingVerification || !verificationCode.trim()}
                    isLoading={isVerifyingCode}
                    loadingText={t.login.verifyCodeSubmitting}
                    onClick={handleVerifyCode}
                    type="button"
                  >
                    {t.login.verifyCodeButton}
                  </RoyalButton>
                  <RoyalButton
                    block
                    className={formStyles.submitButton}
                    variant="ghost"
                    disabled={isVerifyingCode || isResendingVerification || resendCooldown > 0}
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

            <div className={formStyles.divider}>ou</div>

            <p className={formStyles.footer}>
              Ainda não possui uma conta? <Link to="/register">Criar conta</Link>
            </p>

            <p className={formStyles.legal}>
              Ao entrar, você concorda com os <Link to="/terms">Termos de Uso</Link> e a{' '}
              <Link to="/privacy">Política de Privacidade</Link> do Reino.
            </p>
          </form>
        </>
      )}
    </AuthLayout>
  )
}
