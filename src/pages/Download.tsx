import PublicLayout from '../components/layout/PublicLayout'
import { RoyalIcon } from '../components/icons/RoyalIcon'
import { gameClientDownloadUrl, supportDiscordUrl } from '../data/siteLinks'
import { useTranslation } from '../i18n'

const downloadMirrors = [gameClientDownloadUrl]

export default function Download() {
  const { t } = useTranslation()

  return (
    <PublicLayout>
      <main className="download-page">
        <section className="download-hero">
          <p className="legal-kicker">{t.downloadPage.kicker}</p>
          <h1>{t.downloadPage.title}</h1>
          <p>{t.downloadPage.description}</p>

          <div className="download-actions" aria-label={t.downloadPage.description}>
            {downloadMirrors.map((href, index) => (
              <a className="download-mirror" href={href} key={href} rel="noopener noreferrer" target="_blank">
                <RoyalIcon name="download" size="lg" />
                <span>
                  <strong>{t.downloadPage.linkLabel} {index + 1}</strong>
                  <small>{t.downloadPage.provider}</small>
                </span>
              </a>
            ))}
          </div>

          <p className="download-note">{t.downloadPage.note}</p>

          <div className="download-support">
            <a
              className="home-action-button secondary"
              href={supportDiscordUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              {t.downloadPage.support}
            </a>
          </div>
        </section>

        <section className="download-steps" aria-label={t.downloadPage.stepsLabel}>
          {t.downloadPage.steps.map((step, index) => (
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
