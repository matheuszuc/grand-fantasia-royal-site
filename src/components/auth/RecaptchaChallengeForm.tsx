import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from '../../i18n'
import Alert from '../ui/Alert'
import LoadingButton from '../ui/LoadingButton'

type RecaptchaChallengeFormProps = {
  maskedEmail: string
  // ISO timestamp when the challenge (and its code) expires.
  expiresAt: string
  isSubmitting: boolean
  isRestarting: boolean
  errorMessage?: string
  onSubmit: (code: string) => void
  onRestart: () => void
}

function secondsUntil(expiresAt: string) {
  const remainingMs = new Date(expiresAt).getTime() - Date.now()
  return Math.max(0, Math.ceil(remainingMs / 1000))
}

function formatMmSs(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

// Second-factor step shown when reCAPTCHA returns an intermediate score. Kept
// separate from the post-signup e-mail verification UI: this gates the login/
// register from completing at all, and each attempt is a brand-new challenge
// (there is no "resend code" endpoint — "restart" redoes the original action).
export default function RecaptchaChallengeForm({
  maskedEmail,
  expiresAt,
  isSubmitting,
  isRestarting,
  errorMessage,
  onSubmit,
  onRestart,
}: RecaptchaChallengeFormProps) {
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [remaining, setRemaining] = useState(() => secondsUntil(expiresAt))

  // Reset the code input and the countdown whenever a new challenge arrives.
  useEffect(() => {
    setCode('')
    setRemaining(secondsUntil(expiresAt))
  }, [expiresAt])

  useEffect(() => {
    if (remaining <= 0) {
      return undefined
    }

    const timer = window.setInterval(() => {
      setRemaining(secondsUntil(expiresAt))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [expiresAt, remaining])

  const isExpired = remaining <= 0
  const canSubmit = useMemo(
    () => code.length === 6 && !isExpired && !isSubmitting && !isRestarting,
    [code, isExpired, isSubmitting, isRestarting],
  )

  function handleSubmit() {
    if (!canSubmit) {
      return
    }

    onSubmit(code)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1 text-center">
        <h2 className="text-lg font-black text-white">{t.recaptchaChallenge.title}</h2>
        <p className="text-sm text-white/80">{t.recaptchaChallenge.instruction}</p>
        <p className="text-sm font-bold tracking-wide text-cyan-100">{maskedEmail}</p>
      </div>

      {errorMessage && <Alert tone="error">{errorMessage}</Alert>}
      {isExpired && <Alert tone="error">{t.recaptchaChallenge.expired}</Alert>}

      <div>
        <label className="auth-label" htmlFor="recaptcha-challenge-code">
          {t.recaptchaChallenge.codeLabel}
        </label>
        <input
          autoComplete="one-time-code"
          className="min-h-12 w-full rounded-lg border border-white/20 bg-white/10 px-4 py-3 text-center text-lg font-black tracking-[0.24em] text-white outline-2 outline-offset-2 outline-transparent transition placeholder:text-white/35 focus:border-cyan-200"
          disabled={isSubmitting || isRestarting || isExpired}
          id="recaptcha-challenge-code"
          inputMode="numeric"
          maxLength={6}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              handleSubmit()
            }
          }}
          placeholder={t.recaptchaChallenge.codePlaceholder}
          value={code}
        />
      </div>

      {!isExpired && (
        <p className="text-center text-sm text-white/70">
          {t.recaptchaChallenge.expiresIn} {formatMmSs(remaining)}
        </p>
      )}

      <LoadingButton
        className="w-full"
        disabled={!canSubmit}
        isLoading={isSubmitting}
        loadingText={t.recaptchaChallenge.verifying}
        onClick={handleSubmit}
        type="button"
      >
        {t.recaptchaChallenge.verifyButton}
      </LoadingButton>

      <LoadingButton
        className="w-full"
        disabled={isSubmitting || isRestarting}
        isLoading={isRestarting}
        loadingText={t.recaptchaChallenge.restarting}
        onClick={onRestart}
        type="button"
      >
        {t.recaptchaChallenge.restart}
      </LoadingButton>
    </div>
  )
}
