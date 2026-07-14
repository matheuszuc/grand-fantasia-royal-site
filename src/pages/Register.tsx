import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import AuthField from '../components/auth/AuthField'
import AuthPasswordField from '../components/auth/AuthPasswordField'
import FormError from '../components/auth/FormError'
import RecaptchaChallengeForm from '../components/auth/RecaptchaChallengeForm'
import { executeRecaptcha, isRecaptchaRequired } from '../components/auth/recaptchaV3'
import Header from '../components/layout/Header'
import Alert from '../components/ui/Alert'
import { RoyalButton, Seal } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import { useTranslation } from '../i18n'
import { registerSchema } from '../features/auth/schemas/registerSchema'
import { authApi, isChallenge } from '../features/auth/services/authApi'
import type { AuthChallenge, RegisterFormValues } from '../features/auth/types/authTypes'
import { getApiErrorMessage } from '../services/api'

// Advisory check: flags 3+ consecutive ascending/descending chars within the
// a-z or 0-9 ranges (e.g. "abc", "321"). Not enforced server-side — just guides
// the user toward a less guessable password.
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
  // reCAPTCHA intermediate-score fallback: registration is held until the
  // e-mailed code is confirmed. Distinct from the post-signup e-mail
  // verification at /verify-email, which still runs after this passes.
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

  // Runs after the fallback passes (or directly when there is no challenge):
  // sends the user to the existing post-signup e-mail verification screen.
  function goToVerifyEmail(email: string) {
    navigate('/verify-email', { state: { email, mode: 'sent' } })
  }

  // Core register attempt, shared by the form submit and the challenge "restart".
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
      // Backend returns a generic code for wrong/expired/exhausted; the
      // component handles expiry locally via the countdown.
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
    { label: 'Apenas letras minúsculas (a-z) e números (0-9)', met: /^[a-z0-9]+$/.test(passwordValue) },
    { label: 'Sem sequências óbvias (abc, 123…)', met: passwordValue.length > 0 && !hasObviousSequence(passwordValue) },
  ]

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
              <h1>{t.register.title}</h1>
              <p className="auth-sub">{t.register.subtitle}</p>

              <form onSubmit={handleSubmit(onSubmit)} noValidate>
                {errorMessage && (
                  <div style={{ marginBottom: 18 }}>
                    <Alert tone="error">{errorMessage}</Alert>
                  </div>
                )}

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
                  hint={
                    <ul className="password-rules">
                      {passwordRules.map((rule) => (
                        <li className={rule.met ? 'rule met' : 'rule'} key={rule.label}>
                          <span className="tick">{rule.met ? '✓' : '○'}</span>
                          {rule.label}
                        </li>
                      ))}
                    </ul>
                  }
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

                <div className="field-row" style={{ alignItems: 'flex-start', marginBottom: 8 }}>
                  <label style={{ alignItems: 'flex-start' }}>
                    <input id="terms" type="checkbox" style={{ marginTop: 2 }} {...register('terms')} />
                    <span>
                      {t.register.terms1} <Link to="/terms">{t.register.termsLink}</Link> {t.register.terms2}{' '}
                      <Link to="/privacy">{t.register.privacyLink}</Link>.
                    </span>
                  </label>
                </div>
                <FormError message={errors.terms?.message} />

                <div style={{ marginTop: 16 }}>
                  <RoyalButton
                    block
                    disabled={!termsAccepted}
                    isLoading={isSubmitting}
                    loadingText={t.register.submitting}
                    type="submit"
                  >
                    {t.register.submit}
                  </RoyalButton>
                </div>

                <p className="auth-footer" style={{ marginTop: 22 }}>
                  {t.register.hasAccount} <Link to="/login">{t.register.signIn}</Link>
                </p>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
