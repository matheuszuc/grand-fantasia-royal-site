import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import Alert from '../components/ui/Alert'
import LoadingButton from '../components/ui/LoadingButton'
import PasswordInput from '../components/ui/PasswordInput'
import PasswordRequirements from '../components/auth/PasswordRequirements'
import FormError from '../components/auth/FormError'
import { useAuth } from '../contexts/AuthContext'
import { authApi } from '../features/auth/services/authApi'
import {
  changePasswordSchema,
  type ChangePasswordFormValues,
} from '../features/auth/schemas/changePasswordSchema'
import { getPasswordRuleStatus } from '../features/auth/schemas/passwordPolicy'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { getApiErrorMessage } from '../services/api'

export default function UserChangePassword() {
  const { setUser } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [errorMessage, setErrorMessage] = useState<string>()
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    watch,
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })
  const status = getPasswordRuleStatus(watch('newPassword') ?? '')
  const rules = [
    { label: t.auth.passwordRuleMin, met: status.minLength },
    { label: t.auth.passwordRuleUpper, met: status.uppercase },
    { label: t.auth.passwordRuleLower, met: status.lowercase },
    { label: t.auth.passwordRuleNumber, met: status.number },
    { label: t.auth.passwordRuleSpecial, met: status.special },
  ]

  async function onSubmit(values: ChangePasswordFormValues) {
    setErrorMessage(undefined)
    try {
      await authApi.changePassword(values)
      setUser(null)
      navigate('/login?passwordChanged=1', { replace: true })
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error))
    }
  }

  return (
    <AuthenticatedLayout title={t.changePassword.title} subtitle={t.changePassword.subtitle}>
      <main className="mx-auto w-full max-w-xl rounded-2xl border border-white/10 bg-black/25 p-6 shadow-xl">
        <form className="space-y-5" onSubmit={handleSubmit(onSubmit)} noValidate>
          {errorMessage && <Alert tone="error">{errorMessage}</Alert>}
          <div>
            <label className="auth-label" htmlFor="currentPassword">{t.changePassword.currentLabel}</label>
            <PasswordInput id="currentPassword" autoComplete="current-password" {...register('currentPassword')} />
            <FormError message={errors.currentPassword?.message} />
          </div>
          <div>
            <label className="auth-label" htmlFor="newPassword">{t.changePassword.newLabel}</label>
            <PasswordInput id="newPassword" autoComplete="new-password" {...register('newPassword')} />
            <FormError message={errors.newPassword?.message} />
            <PasswordRequirements ariaLabel={t.auth.passwordRequirements} rules={rules} />
          </div>
          <div>
            <label className="auth-label" htmlFor="confirmPassword">{t.changePassword.confirmLabel}</label>
            <PasswordInput id="confirmPassword" autoComplete="new-password" {...register('confirmPassword')} />
            <FormError message={errors.confirmPassword?.message} />
          </div>
          <LoadingButton className="w-full" isLoading={isSubmitting} loadingText={t.changePassword.submitting} type="submit">
            {t.changePassword.submit}
          </LoadingButton>
        </form>
      </main>
    </AuthenticatedLayout>
  )
}
