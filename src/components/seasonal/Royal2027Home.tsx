import { Link } from 'react-router-dom'
import { BRAND } from '../../config/brand'
import { useTranslation } from '../../i18n'

export function Royal2027Home({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation()
  const copy = t.season.royal2027

  const cards = [
    { title: copy.newsTitle, desc: copy.newsDesc, to: '/#noticias', thumb: 'news' },
    { title: copy.dailyTitle, desc: copy.dailyDesc, to: '/painel/login-diario', thumb: 'daily' },
    { title: copy.hallTitle, desc: copy.hallDesc, to: '/hall-da-fama', thumb: 'hall' },
  ] as const

  return (
    <div className="r27-home">
      <section className="r27-hero" aria-labelledby="landing-title">
        <div className="r27-hero-aura" aria-hidden="true" />
        <div className="r27-hero-content">
          <img
            className="r27-hero-crest"
            src="/assets/2027/crown.webp"
            alt="GF Royal"
            width="920"
            height="460"
            fetchPriority="high"
          />
          <p className="r27-hero-eyebrow">{copy.eyebrow}</p>
          <h1 id="landing-title" className="r27-hero-title">{copy.headline}</h1>
          <p className="r27-hero-subtitle">{copy.subtitle}</p>
          <div className="r27-hero-actions">
            <Link className="r27-btn-gold" to={signedIn ? '/painel' : '/register'}>
              {signedIn ? copy.panelCta : copy.createAccount}
            </Link>
            <Link className="r27-btn-crystal" to="/download">
              <i className="bx bx-download" aria-hidden="true" />
              <span>{copy.downloadCta}</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="r27-showcase" aria-label={t.season.newYear.highlights}>
        <div className="r27-feature-grid">
          {cards.map((card) => (
            <Link className="r27-feature-card" key={card.to} to={card.to}>
              <span className={`r27-feature-thumb r27-feature-thumb--${card.thumb}`} aria-hidden="true" />
              <div className="r27-feature-body">
                <strong>{card.title}</strong>
                <span>{card.desc}</span>
              </div>
            </Link>
          ))}
        </div>

        <div className="r27-discord-strip">
          <div className="r27-discord-info">
            <span className="r27-discord-icon" aria-hidden="true">
              <i className="bx bxl-discord-alt" />
            </span>
            <div>
              <strong>{copy.discordTitle}</strong>
              <span>{copy.discordSubtitle}</span>
            </div>
          </div>
          <a className="r27-discord-cta" href={BRAND.discord} target="_blank" rel="noopener noreferrer">
            {copy.discordCta}
          </a>
        </div>
      </section>
    </div>
  )
}
