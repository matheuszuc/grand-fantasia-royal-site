// reCAPTCHA v2 checkbox ("I'm not a robot"), com desafio visual quando o
// Google exigir. Substitui o antigo fluxo v3 (score/action, invisivel).
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'

const SITE_KEY = import.meta.env.VITE_RECAPTCHA_V2_SITE_KEY as string | undefined

type GrecaptchaRenderOptions = {
  sitekey: string
  callback: (token: string) => void
  'expired-callback'?: () => void
  'error-callback'?: () => void
}

type Grecaptcha = {
  render: (container: HTMLElement, options: GrecaptchaRenderOptions) => number
  reset: (widgetId?: number) => void
  ready: (callback: () => void) => void
}

declare global {
  interface Window {
    grecaptcha?: Grecaptcha
  }
}

let scriptPromise: Promise<void> | undefined

function loadRecaptchaScript() {
  if (window.grecaptcha) {
    return Promise.resolve()
  }

  if (scriptPromise) {
    return scriptPromise
  }

  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.async = true
    script.defer = true
    script.src = 'https://www.google.com/recaptcha/api.js'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Não foi possível carregar o reCAPTCHA.'))
    document.head.appendChild(script)
  })

  return scriptPromise
}

/** True quando uma site key esta configurada e o widget deve ser exibido/exigido. */
export function isRecaptchaV2Required(): boolean {
  return Boolean(SITE_KEY)
}

export type RecaptchaV2Handle = {
  reset: () => void
}

type RecaptchaV2Props = {
  onChange: (token: string | undefined) => void
}

/**
 * Widget visivel do reCAPTCHA v2. O token e reportado via onChange e nunca
 * reutilizado: reset() deve ser chamado apos qualquer erro ou nova tentativa.
 */
const RecaptchaV2 = forwardRef<RecaptchaV2Handle, RecaptchaV2Props>(function RecaptchaV2(
  { onChange },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<number | undefined>(undefined)
  const [loadError, setLoadError] = useState(false)

  useImperativeHandle(ref, () => ({
    reset: () => {
      if (widgetIdRef.current !== undefined) {
        window.grecaptcha?.reset(widgetIdRef.current)
      }
      onChange(undefined)
    },
  }))

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) {
      return
    }

    let cancelled = false

    loadRecaptchaScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.grecaptcha) return

        window.grecaptcha.ready(() => {
          if (cancelled || !containerRef.current || !window.grecaptcha) return

          widgetIdRef.current = window.grecaptcha.render(containerRef.current, {
            sitekey: SITE_KEY,
            callback: (token) => onChange(token),
            'expired-callback': () => onChange(undefined),
            'error-callback': () => onChange(undefined),
          })
        })
      })
      .catch(() => setLoadError(true))

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!SITE_KEY) {
    return null
  }

  return (
    <div>
      <div ref={containerRef} />
      {loadError && (
        <p role="alert" style={{ color: 'var(--color-error, #ef4444)', fontSize: '0.875rem' }}>
          Não foi possível carregar o reCAPTCHA. Recarregue a página.
        </p>
      )}
    </div>
  )
})

export default RecaptchaV2
