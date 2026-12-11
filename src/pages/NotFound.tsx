import { useSeason } from '../components/seasonal/SeasonProvider'
import { Link } from 'react-router-dom'
import PublicLayout from '../components/layout/PublicLayout'

export default function NotFound() {
  const season = useSeason()
  return (
    <PublicLayout variant="auth">
      <main className="auth-main">
        <section className="relative z-10 max-w-xl px-6 text-center">
          <p className="mb-2 text-sm font-bold uppercase tracking-[0.24em] text-cyan-100">404</p>
          <h1 className="text-4xl font-black text-white sm:text-5xl">Página não encontrada</h1>
          <p className="mt-4 text-white/75">
            {season === 'christmas'
              ? 'Essa página se perdeu na neve. Volte para a Home e continue a festa de Natal.'
              : 'Esta página não foi encontrada. Volte ao início para continuar sua aventura.'}
          </p>
          <Link
            className="mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-white px-5 py-3 text-sm font-bold text-slate-950 shadow-[0_0_24px_rgba(255,255,255,0.18)] transition hover:bg-cyan-100"
            to="/"
          >
            Voltar para Home
          </Link>
        </section>
      </main>
    </PublicLayout>
  )
}
