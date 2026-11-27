// Ultima linha de defesa contra tela em branco: se qualquer componente lancar
// durante render/commit, mostramos este fallback em vez de desmontar tudo.
// Propositalmente independente do layout, do I18nProvider e de dados da API,
// que podem ser justamente a causa do crash: textos estaticos e estilos inline.
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportClientError } from '../../utils/clientErrorReporter'

type Copy = { title: string; message: string; reload: string; home: string }

const COPY: Record<'pt-BR' | 'en-US' | 'es' | 'fr', Copy> = {
  'pt-BR': {
    title: 'Algo deu errado',
    message: 'Não foi possível exibir esta página. Recarregue e tente novamente.',
    reload: 'Recarregar',
    home: 'Voltar ao início',
  },
  'en-US': {
    title: 'Something went wrong',
    message: 'We could not display this page. Reload and try again.',
    reload: 'Reload',
    home: 'Back to home',
  },
  es: {
    title: 'Algo salió mal',
    message: 'No fue posible mostrar esta página. Recarga e inténtalo de nuevo.',
    reload: 'Recargar',
    home: 'Volver al inicio',
  },
  fr: {
    title: 'Une erreur est survenue',
    message: "Impossible d'afficher cette page. Rechargez et réessayez.",
    reload: 'Recharger',
    home: "Retour à l'accueil",
  },
}

export function resolveFallbackCopy(): Copy {
  try {
    const saved = window.localStorage.getItem('su_lang')
    if (saved && saved in COPY) return COPY[saved as keyof typeof COPY]
  } catch {
    // ignore
  }
  try {
    const browser = (navigator.language || '').toLowerCase()
    if (browser.startsWith('en')) return COPY['en-US']
    if (browser.startsWith('es')) return COPY.es
    if (browser.startsWith('fr')) return COPY.fr
  } catch {
    // ignore
  }
  return COPY['pt-BR']
}

const buttonStyle = {
  minHeight: 44,
  padding: '10px 20px',
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,0.35)',
  font: 'inherit',
  fontWeight: 700,
  cursor: 'pointer',
} as const

type Props = { children: ReactNode }
type State = { failed: boolean }

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown, _info: ErrorInfo) {
    reportClientError(error, 'boundary')
  }

  render() {
    if (!this.state.failed) return this.props.children

    const copy = resolveFallbackCopy()
    return (
      <main
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 16,
          background: 'rgb(var(--tone-plum-dark-alt))',
          color: '#f8fafc',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          textAlign: 'center',
        }}
      >
        <div style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 22, margin: '0 0 12px' }}>{copy.title}</h1>
          <p style={{ margin: '0 0 20px', lineHeight: 1.5 }}>{copy.message}</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={() => window.location.reload()}
              style={{ ...buttonStyle, background: '#f8fafc', color: 'rgb(var(--tone-plum-dark-alt))' }}
              type="button"
            >
              {copy.reload}
            </button>
            <button
              onClick={() => window.location.assign('/')}
              style={{ ...buttonStyle, background: 'transparent', color: '#f8fafc' }}
              type="button"
            >
              {copy.home}
            </button>
          </div>
        </div>
      </main>
    )
  }
}
