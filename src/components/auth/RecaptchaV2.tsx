// reCAPTCHA v2 checkbox ("I'm not a robot"), com desafio visual quando o
// Google exigir. Substitui o antigo fluxo v3 (score/action, invisivel).
//
// Qualquer falha do Google (script bloqueado/lento, dominio invalido para a
// chave, render/reset lancando) fica contida aqui: o componente mostra uma
// mensagem e um botao de nova tentativa, sem nunca derrubar a pagina. A
// verificacao continua obrigatoria no backend; sem token o envio nao acontece.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from '../../i18n'

const SITE_KEY = import.meta.env.VITE_RECAPTCHA_V2_SITE_KEY as string | undefined
const SCRIPT_LOAD_TIMEOUT_MS = 15_000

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
    const timer = window.setTimeout(() => reject(new Error('reCAPTCHA load timeout')), SCRIPT_LOAD_TIMEOUT_MS)
    script.async = true
    script.defer = true
    script.src = 'https://www.google.com/recaptcha/api.js'
    script.onload = () => {
      window.clearTimeout(timer)
      resolve()
    }
    script.onerror = () => {
      window.clearTimeout(timer)
      script.remove()
      reject(new Error('reCAPTCHA load failed'))
    }
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    // Nao guarda a falha em cache: a proxima tentativa injeta o script de novo.
    scriptPromise = undefined
    throw error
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
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<number | undefined>(undefined)
  const onChangeRef = useRef(onChange)
  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  onChangeRef.current = onChange

  const fail = useCallback(() => {
    onChangeRef.current(undefined)
    setLoadError(true)
  }, [])

  useImperativeHandle(ref, () => ({
    reset: () => {
      try {
        if (widgetIdRef.current !== undefined) {
          window.grecaptcha?.reset(widgetIdRef.current)
        }
      } catch {
        setLoadError(true)
      }
      onChange(undefined)
    },
  }))

  useEffect(() => {
    const container = containerRef.current
    if (!SITE_KEY || !container) {
      return
    }

    let cancelled = false

    loadRecaptchaScript()
      .then(() => {
        const grecaptcha = window.grecaptcha
        if (cancelled) return
        if (!grecaptcha || typeof grecaptcha.ready !== 'function') throw new Error('reCAPTCHA unavailable')

        grecaptcha.ready(() => {
          if (cancelled) return
          try {
            // Cada tentativa usa um alvo novo: o Google recusa render duplo no mesmo elemento.
            const target = document.createElement('div')
            container.replaceChildren(target)
            widgetIdRef.current = grecaptcha.render(target, {
              sitekey: SITE_KEY,
              callback: (token) => {
                setLoadError(false)
                onChangeRef.current(token)
              },
              'expired-callback': () => onChange(undefined),
              'error-callback': () => fail(),
            })
          } catch {
            fail()
          }
        })
      })
      .catch(() => {
        if (!cancelled) fail()
      })

    return () => {
      cancelled = true
    }
  }, [attempt, fail])

  if (!SITE_KEY) {
    return null
  }

  return (
    <div>
      <div ref={containerRef} />
      {loadError && (
        <div role="alert" style={{ color: 'var(--color-error, #ef4444)', fontSize: '0.875rem' }}>
          <p>{t.auth.recaptchaLoadFailed}</p>
          <button
            onClick={() => {
              widgetIdRef.current = undefined
              setLoadError(false)
              setAttempt((current) => current + 1)
            }}
            style={{ textDecoration: 'underline' }}
            type="button"
          >
            {t.auth.recaptchaRetry}
          </button>
        </div>
      )}
    </div>
  )
})

export default RecaptchaV2
