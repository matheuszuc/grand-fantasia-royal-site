// reCAPTCHA v3 (score, invisivel). O script e carregado sob demanda quando
// VITE_RECAPTCHA_SITE_KEY existir, evitando chave fixa no HTML.

const SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined

// VITE_RECAPTCHA_ENABLED=false desativa explicitamente (bypass de dev).
// Ausente ou qualquer outro valor = ativo sempre que a SITE_KEY existir.
const EXPLICITLY_DISABLED = import.meta.env.VITE_RECAPTCHA_ENABLED === 'false'

type Grecaptcha = {
  ready: (callback: () => void) => void
  execute: (siteKey: string, options: { action: string }) => Promise<string>
}

declare global {
  interface Window {
    grecaptcha?: Grecaptcha
  }
}

let recaptchaScriptPromise: Promise<void> | undefined

function loadRecaptchaScript(siteKey: string) {
  if (window.grecaptcha) {
    return Promise.resolve()
  }

  if (recaptchaScriptPromise) {
    return recaptchaScriptPromise
  }

  recaptchaScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.async = true
    script.defer = true
    script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Nao foi possivel carregar o reCAPTCHA v3.'))
    document.head.appendChild(script)
  })

  return recaptchaScriptPromise
}

/** True quando o reCAPTCHA esta ativo e um token deve ser obtido/enviado. */
export function isRecaptchaRequired(): boolean {
  return Boolean(SITE_KEY) && !EXPLICITLY_DISABLED
}

/**
 * Executa o reCAPTCHA v3 para a acao informada e devolve o token.
 * Retorna undefined quando o reCAPTCHA esta desativado (dev).
 * Lanca se o script ainda nao carregou ou a execucao falhar.
 */
export async function executeRecaptcha(action: string): Promise<string | undefined> {
  if (!SITE_KEY || !isRecaptchaRequired()) {
    return undefined
  }

  await loadRecaptchaScript(SITE_KEY)

  const grecaptcha = window.grecaptcha

  if (!grecaptcha || !SITE_KEY) {
    throw new Error('reCAPTCHA v3 nao carregado.')
  }

  await new Promise<void>((resolve) => grecaptcha.ready(resolve))

  return grecaptcha.execute(SITE_KEY, { action })
}
