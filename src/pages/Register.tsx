import { zodResolver } from '@hookform/resolvers/zod'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AuthAlert,
  AuthField,
  AuthLayout,
  AuthPasswordField,
  PasswordRequirements,
  RecaptchaChallengeForm,
} from '../components/auth'
import formStyles from '../components/auth/AuthForm.module.css'
import FormError from '../components/auth/FormError'
import RecaptchaV2, { isRecaptchaV2Required, type RecaptchaV2Handle } from '../components/auth/RecaptchaV2'
import { RoyalButton } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { PASSWORD_MATCHES_IDENTIFIER, passwordMatchesIdentifier, registerSchema } from '../features/auth/schemas/registerSchema'
import { getPasswordRuleStatus } from '../features/auth/schemas/passwordPolicy'
import { authApi, isChallenge, isPendingVerification } from '../features/auth/services/authApi'
import { getLocalizedRegisterError, getLocalizedRegisterErrorCode, getRegisterErrorField } from '../features/auth/registerErrors'
import type { AuthChallenge, RegisterFormValues } from '../features/auth/types/authTypes'

export default function Register() {
  const { register: registerAccount } = useAuth()
  const { t, lang } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const invitationCode = searchParams.get('convite')?.trim() ?? ''
  const [errorMessage, setErrorMessage] = useState<string>()
  const [challenge, setChallenge] = useState<AuthChallenge>()
  const [lastValues, setLastValues] = useState<RegisterFormValues>()
  const [challengeError, setChallengeError] = useState<string>()
  const [isSubmittingChallenge, setIsSubmittingChallenge] = useState(false)
  const [isRestartingChallenge, setIsRestartingChallenge] = useState(false)
  const [isSubmittingRecaptcha, setIsSubmittingRecaptcha] = useState(false)
  const [recaptchaToken, setRecaptchaToken] = useState<string>()
  const recaptchaRef = useRef<RecaptchaV2Handle>(null)
  const submissionInFlightRef = useRef(false)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    setError,
    setFocus,
    watch,
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      username: '',
      email: '',
      password: '',
      confirmPassword: '',
      terms: false,
      invitationCode,
    },
  })

  function continueRegistration(email: string, discordRegistrationRequired: boolean) {
    if (discordRegistrationRequired) {
      navigate('/register/discord', { state: { email } })
      return
    }

    navigate('/verify-email', { state: { email, mode: 'sent' } })
  }

  async function runRegister(values: RegisterFormValues) {
    if (submissionInFlightRef.current) return
    submissionInFlightRef.current = true
    setIsSubmittingRecaptcha(true)
    setErrorMessage(undefined)
    setChallengeError(undefined)
    setLastValues(values)

    try {
      if (isRecaptchaV2Required() && !recaptchaToken) {
        setErrorMessage(getLocalizedRegisterErrorCode('RECAPTCHA_EXECUTION_FAILED', t.register.errors))
        return
      }

      const outcome = await registerAccount({ ...values, recaptchaToken }, lang)

      if (isChallenge(outcome)) {
        setChallenge(outcome.challenge)
        return
      }

      if (isPendingVerification(outcome)) {
        navigate('/verify-email', {
          state: {
            email: values.email,
            mode: 'sent',
            pendingRegistration: true,
            retryAfterSeconds: outcome.retryAfterSeconds,
          },
        })
        return
      }

      continueRegistration(values.email, outcome.discordRegistrationRequired)
    } catch (error) {
      setChallenge(undefined)
      recaptchaRef.current?.reset()
      const message = getLocalizedRegisterError(error, t.register.errors)
      const field = getRegisterErrorField(error)
      if (field) {
        // Show field errors next to the field (not only at the top) so the user doesn't blame the captcha.
        setError(field, { type: 'server', message })
        setFocus(field)
        document.getElementById(field)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        setErrorMessage(message)
      }
    } finally {
      submissionInFlightRef.current = false
      setIsSubmittingRecaptcha(false)
    }
  }

  async function onSubmit(values: RegisterFormValues) {
    await runRegister(values)
  }

  async function handleChallengeSubmit(code: string) {
    if (!challenge || !lastValues) {
      return
    }

    setIsSubmittingChallenge(true)
    setChallengeError(undefined)

    try {
      const outcome = await authApi.completeRegisterFallback(
        challenge.challengeToken,
        code,
        lastValues.password,
      )
      navigate('/verify-email', { state: { email: lastValues.email, mode: 'sent', pendingRegistration: true, retryAfterSeconds: outcome.retryAfterSeconds } })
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
      await runRegister(lastValues)
    } finally {
      setIsRestartingChallenge(false)
    }
  }

  const passwordValue = watch('password') ?? ''
  const passwordStatus = getPasswordRuleStatus(passwordValue)
  const matchesIdentifier = passwordMatchesIdentifier(passwordValue, watch('username') ?? '', watch('email') ?? '')
  const passwordError = errors.password?.message === PASSWORD_MATCHES_IDENTIFIER
    ? t.register.errors.passwordMatchesIdentifier
    : errors.password?.message
  const passwordRules = [
    { label: t.auth.passwordRuleMin, met: passwordStatus.minLength },
    { label: t.auth.passwordRuleLetter, met: passwordStatus.letter },
    { label: t.auth.passwordRuleNumber, met: passwordStatus.number },
    { label: t.auth.passwordRuleNotIdentifier, met: passwordValue.length > 0 && !matchesIdentifier },
  ]

  return (
    <AuthLayout
      art="register"
      eyebrow="Nova conta"
      title="Uma nova jornada começa aqui."
      subtitle="Crie sua conta e faça parte do reino."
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
            Crie sua conta
          </h1>
          <p className={formStyles.description}>Preencha os dados abaixo para iniciar sua jornada.</p>

          <form className={formStyles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
            <input type="hidden" {...register('invitationCode')} />
            {errorMessage && <AuthAlert tone="error">{errorMessage}</AuthAlert>}

            <AuthField
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              error={errors.username?.message}
              id="username"
              label={t.register.usernameLabel}
              placeholder={t.register.usernamePlaceholder}
              {...register('username')}
            />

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
              autoComplete="new-password"
              error={passwordError}
              id="password"
              label={t.auth.password}
              maxLength={20}
              placeholder={t.auth.passwordPlaceholder}
              hint={<PasswordRequirements ariaLabel={t.auth.passwordRequirements} rules={passwordRules} invalidSymbolMessage={passwordStatus.invalidSymbol ? t.auth.passwordInvalidSymbol : undefined} />}
              {...register('password')}
            />

            <AuthPasswordField
              autoComplete="new-password"
              error={errors.confirmPassword?.message}
              id="confirmPassword"
              label={t.register.confirmPasswordLabel}
              maxLength={20}
              placeholder={t.register.confirmPasswordPlaceholder}
              {...register('confirmPassword')}
            />

            <div className={`${formStyles.row} ${formStyles.terms}`}>
              <label>
                <input id="terms" type="checkbox" aria-describedby="terms-error" {...register('terms')} />
                <span>
                  {t.register.terms1}{' '}
                  <Link rel="noopener noreferrer" target="_blank" to="/termos">{t.register.termsLink}</Link>{' '}
                  {t.register.terms2}{' '}
                  <Link rel="noopener noreferrer" target="_blank" to="/privacidade">{t.register.privacyLink}</Link>.
                </span>
              </label>
            </div>
            <div id="terms-error"><FormError message={errors.terms?.message} /></div>

            {isRecaptchaV2Required() && (
              <RecaptchaV2 ref={recaptchaRef} onChange={setRecaptchaToken} />
            )}

            <RoyalButton
              block
              className={formStyles.submitButton}
              disabled={isRecaptchaV2Required() && !recaptchaToken}
              isLoading={isSubmitting || isSubmittingRecaptcha}
              loadingText={t.register.submitting}
              type="submit"
            >
              Criar conta
            </RoyalButton>

            <p className={formStyles.footer}>
              Já possui uma conta? <Link to="/login">Entrar</Link>
            </p>
          </form>
        </>
      )}
    </AuthLayout>
  )
}
