import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AuthCard from '../components/auth/AuthCard'
import AuthHeader from '../components/auth/AuthHeader'
import FormError from '../components/auth/FormError'
import PasswordRequirements from '../components/auth/PasswordRequirements'
import PublicLayout from '../components/layout/PublicLayout'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import LoadingButton from '../components/ui/LoadingButton'
import PasswordInput from '../components/ui/PasswordInput'
import { resetPasswordSchema } from '../features/auth/schemas/resetPasswordSchema'
import { getPasswordRuleStatus } from '../features/auth/schemas/passwordPolicy'
import { authApi } from '../features/auth/services/authApi'
import type { ResetPasswordFormValues } from '../features/auth/types/authTypes'
import { useTranslation, type Translations } from '../i18n'
import { ApiError } from '../services/api'

export const RESET_SUCCESS_REDIRECT_MS = 5000

function getResetPasswordErrorMessage(error: unknown, t: Translations) {
  if (error instanceof ApiError) {
    if (error.code === 'PASSWORD_RESET_TOKEN_ALREADY_USED') return t.resetPassword.alreadyUsed
    if (error.code === 'PASSWORD_RESET_TOKEN_EXPIRED') return t.resetPassword.expired
    if (error.code === 'INVALID_OR_EXPIRED_TOKEN') return t.resetPassword.invalidToken
    if (error.code === 'PASSWORD_FORMAT_INVALID') return t.resetPassword.passwordInvalid
  }
  return t.resetPassword.genericError
}

export default function ResetPassword() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [status, setStatus] = useState<'idle' | 'success' | 'linkUsed'>('idle')
  const [errorMessage, setErrorMessage] = useState<string>()
  const submittingRef = useRef(false)
  const token = searchParams.get('token')
  const isLocked = status !== 'idle'

  useEffect(() => {
    if (status !== 'success') return
    const timer = window.setTimeout(() => navigate('/login', { replace: true }), RESET_SUCCESS_REDIRECT_MS)
    return () => window.clearTimeout(timer)
  }, [navigate, status])
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    watch,
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      password: '',
      confirmPassword: '',
    },
  })
  const passwordStatus = getPasswordRuleStatus(watch('password') ?? '')
  const passwordRules = [
    { label: t.auth.passwordRuleMin, met: passwordStatus.minLength },
    { label: t.auth.passwordRuleLetter, met: passwordStatus.letter },
    { label: t.auth.passwordRuleNumber, met: passwordStatus.number },
  ]

  async function onSubmit(values: ResetPasswordFormValues) {
    // Evita duplo envio: o link e de uso unico.
    if (submittingRef.current || isLocked) return
    setErrorMessage(undefined)

    if (!token) {
      setErrorMessage(t.resetPassword.invalidToken)
      return
    }

    submittingRef.current = true
    try {
      await authApi.resetPassword(token, values.password)
      setStatus('success')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PASSWORD_RESET_TOKEN_ALREADY_USED') setStatus('linkUsed')
      setErrorMessage(getResetPasswordErrorMessage(error, t))
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <PublicLayout variant="auth">
      <main className="auth-main">
        <AuthCard>
          <AuthHeader
            title={t.resetPassword.title}
            subtitle={t.resetPassword.subtitle}
          />

          {isLocked ? (
            <div className="space-y-5" data-testid="reset-password-done">
              {status === 'success' ? (
                <>
                  <Alert tone="success">{t.resetPassword.success}</Alert>
                  <p className="text-center text-sm text-white/75" role="status">{t.resetPassword.redirecting}</p>
                </>
              ) : (
                <Alert tone="error">{errorMessage}</Alert>
              )}
              <Button fullWidth onClick={() => navigate('/login', { replace: true })} type="button">
                {t.resetPassword.goToLogin}
              </Button>
              {status === 'linkUsed' && (
                <p className="text-center text-sm text-white/75">
                  <Link className="font-bold text-white hover:text-cyan-100" to="/forgot-password">{t.resetPassword.requestNewLink}</Link>
                </p>
              )}
            </div>
          ) : (
          <form className="space-y-5" onSubmit={handleSubmit(onSubmit)} noValidate>
            {!token && <Alert tone="error">{t.resetPassword.invalidToken}</Alert>}
            {errorMessage && <Alert tone="error">{errorMessage}</Alert>}

            <div>
              <label className="auth-label" htmlFor="password">
                {t.resetPassword.passwordLabel}
              </label>
              <PasswordInput
                autoComplete="new-password"
                error={errors.password?.message}
                id="password"
                maxLength={20}
                placeholder={t.resetPassword.passwordPlaceholder}
                {...register('password')}
              />
              <FormError id="password-error" message={errors.password?.message} />
              <PasswordRequirements ariaLabel={t.auth.passwordRequirements} rules={passwordRules} invalidSymbolMessage={passwordStatus.invalidSymbol ? t.auth.passwordInvalidSymbol : undefined} />
            </div>

            <div>
              <label className="auth-label" htmlFor="confirmPassword">
                {t.resetPassword.confirmLabel}
              </label>
              <PasswordInput
                autoComplete="new-password"
                error={errors.confirmPassword?.message}
                id="confirmPassword"
                maxLength={20}
                placeholder={t.resetPassword.confirmPlaceholder}
                {...register('confirmPassword')}
              />
              <FormError id="confirmPassword-error" message={errors.confirmPassword?.message} />
            </div>

            <LoadingButton
              className="w-full"
              disabled={!token || isSubmitting}
              isLoading={isSubmitting}
              loadingText={t.resetPassword.submitting}
              type="submit"
            >
              {t.resetPassword.submit}
            </LoadingButton>

            <p className="text-center text-sm text-white/75">
              <Link className="font-bold text-white hover:text-cyan-100" to="/login">
                {t.resetPassword.backToLogin}
              </Link>
            </p>
          </form>
          )}
        </AuthCard>
      </main>
    </PublicLayout>
  )
}
