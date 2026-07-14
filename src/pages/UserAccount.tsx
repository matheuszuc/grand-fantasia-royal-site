import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { useAuth } from '../contexts/AuthContext'

function formatStatus(value: string | undefined) {
  if (!value) return 'Indisponível'
  return value
}

export default function UserAccount() {
  const { user } = useAuth()

  return (
    <AuthenticatedLayout>
      <main className="panel-main">
        <section className="panel-hero">
          <p className="panel-hero-kicker">Conta Royal</p>
          <h1>Minha conta</h1>
          <p>Informações da sessão autenticada validadas pelo backend.</p>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <article className="panel-card">
            <p className="panel-card-kicker">Identidade</p>
            <h2 className="panel-card-title">{user?.name ?? 'Jogador'}</h2>
            <dl className="mt-4 grid gap-3 text-sm">
              <div>
                <dt className="text-cyan-100/80">E-mail</dt>
                <dd className="mt-1 font-semibold text-white">{user?.email ?? 'Indisponível'}</dd>
              </div>
              <div>
                <dt className="text-cyan-100/80">Status</dt>
                <dd className="mt-1 font-semibold text-white">{formatStatus(user?.status)}</dd>
              </div>
            </dl>
          </article>

          <article className="panel-card">
            <p className="panel-card-kicker">Segurança</p>
            <h2 className="panel-card-title">Sessão ativa</h2>
            <dl className="mt-4 grid gap-3 text-sm">
              <div>
                <dt className="text-cyan-100/80">E-mail verificado</dt>
                <dd className="mt-1 font-semibold text-white">{user?.emailVerified ? 'Sim' : 'Não'}</dd>
              </div>
              <div>
                <dt className="text-cyan-100/80">Permissão</dt>
                <dd className="mt-1 font-semibold text-white">{user?.role ?? 'USER'}</dd>
              </div>
            </dl>
          </article>
        </section>
      </main>
    </AuthenticatedLayout>
  )
}
