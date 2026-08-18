import { Link } from 'react-router-dom'
import PublicLayout from '../components/layout/PublicLayout'
import { useTranslation } from '../i18n'

// TODO: substituir pela implementacao real quando "Escala" sair do beta.
export default function UnderConstruction() {
  const { t } = useTranslation()
  const message = t.underConstruction

  return (
    <PublicLayout variant="auth">
      <main className="auth-main">
        <section className="relative z-10 max-w-xl px-6 text-center">
          <p className="mb-2 text-3xl text-amber-200" aria-hidden="true">⚒</p>
          <h1 className="text-4xl font-black text-white sm:text-5xl">{message.title}</h1>
          <p className="mt-4 text-white/75">{message.description}</p>
          <Link className="mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-white px-5 py-3 text-sm font-bold text-slate-950 shadow-[0_0_24px_rgba(255,255,255,0.18)] transition hover:bg-cyan-100" to="/">
            {message.backHome}
          </Link>
        </section>
      </main>
    </PublicLayout>
  )
}
