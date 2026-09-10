import PublicLayout from '../components/layout/PublicLayout'
import { supportDiscordUrl } from '../data/siteLinks'

const downloadSteps = [
  'Aguarde a disponibilização do cliente oficial do GF Royal.',
  'Após baixar, extraia os arquivos em uma pasta de sua preferência.',
  'Execute o launcher/cliente conforme instruções do servidor.',
]

export default function Download() {
  return (
    <PublicLayout>
      <main className="download-page">
        <section className="download-hero">
          <p className="legal-kicker">Cliente do servidor</p>
          <h1>Download</h1>
          <p>
            O download do cliente oficial do GF Royal ainda não está disponível.
            Os servidores serão habilitados quando os links oficiais forem publicados.
          </p>

          <div className="download-actions">
            <button
              className="home-action-button primary"
              type="button"
              disabled
            >
              Servidor 1 — Indisponível
            </button>
            <button
              className="home-action-button primary"
              type="button"
              disabled
            >
              Servidor 2 — Indisponível
            </button>
            <a
              className="home-action-button secondary"
              href={supportDiscordUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              Suporte no Discord
            </a>
          </div>
        </section>

        <section className="download-steps" aria-label="Instruções de instalação">
          {downloadSteps.map((step, index) => (
            <article className="download-step" key={step}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <p>{step}</p>
            </article>
          ))}
        </section>
      </main>
    </PublicLayout>
  )
}
