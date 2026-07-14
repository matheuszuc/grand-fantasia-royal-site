import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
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
import { executeRecaptcha, isRecaptchaRequired } from '../components/auth/recaptchaV3'
import { RoyalButton } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { registerSchema } from '../features/auth/schemas/registerSchema'
import { authApi, isChallenge } from '../features/auth/services/authApi'
import type { AuthChallenge, RegisterFormValues } from '../features/auth/types/authTypes'
import { getApiErrorMessage } from '../services/api'

function hasObviousSequence(value: string): boolean {
  const lower = value.toLowerCase()
  for (let i = 0; i + 2 < lower.length; i += 1) {
    const a = lower.charCodeAt(i)
    const b = lower.charCodeAt(i + 1)
    const c = lower.charCodeAt(i + 2)
    const ascending = b - a === 1 && c - b === 1
    const descending = a - b === 1 && b - c === 1
    if (ascending || descending) {
      return true
    }
  }
  return false
}

export default function Register() {
  const { register: registerAccount } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [challenge, setChallenge] = useState<AuthChallenge>()
  const [lastValues, setLastValues] = useState<RegisterFormValues>()
  const [challengeError, setChallengeError] = useState<string>()
  const [isSubmittingChallenge, setIsSubmittingChallenge] = useState(false)
  const [isRestartingChallenge, setIsRestartingChallenge] = useState(false)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    watch,
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      username: '',
      email: '',
      password: '',
      confirmPassword: '',
      terms: false,
    },
  })

  function goToVerifyEmail(email: string) {
    navigate('/verify-email', { state: { email, mode: 'sent' } })
  }

  async function runRegister(values: RegisterFormValues) {
    setErrorMessage(undefined)
    setChallengeError(undefined)
    setLastValues(values)

    let recaptchaToken: string | undefined
    if (isRecaptchaRequired()) {
      try {
        recaptchaToken = await executeRecaptcha('register')
      } catch {
        setChallenge(undefined)
        setErrorMessage(t.auth.recaptchaRequired)
        return
      }
    }

    try {
      const outcome = await registerAccount({ ...values, recaptchaToken })

      if (isChallenge(outcome)) {
        setChallenge(outcome.challenge)
        return
      }

      goToVerifyEmail(values.email)
    } catch (error) {
      setChallenge(undefined)
      setErrorMessage(getApiErrorMessage(error))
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
      await authApi.submitRecaptchaFallback(challenge.challengeToken, code, 'register')
      goToVerifyEmail(lastValues.email)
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
  const termsAccepted = watch('terms')
  const passwordRules = [
    { label: 'Mínimo 10 caracteres', met: passwordValue.length >= 10 && passwordValue.length <= 64 },
    { label: 'Apenas letras minúsculas e números', met: /^[a-z0-9]+$/.test(passwordValue) },
    { label: 'Sem sequências óbvias', met: passwordValue.length > 0 && !hasObviousSequence(passwordValue) },
  ]

  return (
    <AuthLayout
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
              error={errors.password?.message}
              id="password"
              label={t.auth.password}
              placeholder={t.auth.passwordPlaceholder}
              hint={<PasswordRequirements rules={passwordRules} />}
              {...register('password')}
            />

            <AuthPasswordField
              autoComplete="new-password"
              error={errors.confirmPassword?.message}
              id="confirmPassword"
              label={t.register.confirmPasswordLabel}
              placeholder={t.register.confirmPasswordPlaceholder}
              {...register('confirmPassword')}
            />

            <div className={`${formStyles.row} ${formStyles.terms}`}>
              <label>
                <input id="terms" type="checkbox" {...register('terms')} />
                <span>
                  {t.register.terms1} <Link to="/terms">{t.register.termsLink}</Link> {t.register.terms2}{' '}
                  <Link to="/privacy">{t.register.privacyLink}</Link>.
                </span>
              </label>
            </div>
            <FormError message={errors.terms?.message} />

            <RoyalButton
              block
              className={formStyles.submitButton}
              disabled={!termsAccepted}
              isLoading={isSubmitting}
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
