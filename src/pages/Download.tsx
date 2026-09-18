import PublicLayout from '../components/layout/PublicLayout'
import { RoyalIcon } from '../components/icons/RoyalIcon'
import { supportDiscordUrl } from '../data/siteLinks'
import { useTranslation } from '../i18n'

const downloadMirrors = [
  'https://drive.google.com/uc?export=download&id=1TO4Yj4hUYO9BaZA7upOYeOt8NyidvPUP',
  'https://drive.google.com/uc?export=download&id=14fYQO0fwkbmKOQIA7T8TNsaU6HD3Qm2u',
  'https://drive.google.com/uc?export=download&id=10vVbaR4zOyyVs2pZ60GjiMRZLqKkT3bR',
  'https://drive.google.com/uc?export=download&id=1gB6cbzGeNYKQi7YhBsWRP15phklV41mm',
]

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
                  <strong>{t.downloadPage.mirrorLabel} {index + 1}</strong>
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
