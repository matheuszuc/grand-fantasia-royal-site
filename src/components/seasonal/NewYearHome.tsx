import { Link } from 'react-router-dom'
import { useTranslation } from '../../i18n'
import { Fireworks } from './Fireworks'
import { BRAND } from '../../config/brand'

export function NewYearHome({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation()
  const copy = t.season.newYear
  const highlights = [
    { label: copy.news, to: '/#noticias' },
    { label: t.panel.nav.dailyLogin, to: '/painel/login-diario' },
    { label: t.nav.hallOfFame, to: '/hall-da-fama' },
  ]

  return (
    <>
      <section className="ny-hero" aria-labelledby="landing-title">
        <Fireworks />
        <div className="ny-copy">
          <img src="/assets/2027/crown.webp" alt="" width="920" height="460" fetchPriority="high" />
          <p>✦ Grand Fantasia Royal ✦</p>
          <h1 id="landing-title">{copy.title} <span>2027</span></h1>
          <p>{copy.subtitle}</p>
          <Link className="ny-button ny-play" to={signedIn ? '/painel' : '/register'}>
            {signedIn ? copy.panel : copy.play}
          </Link>
          <Link className="ny-download" to="/download"><i className="bx bx-download" aria-hidden="true" /> {copy.download}</Link>
        </div>
      </section>
      <section className="ny-highlights" aria-labelledby="ny-title">
        <div className="ny-heading">
          <h2 id="ny-title">{copy.highlights}</h2>
          <a href={BRAND.discord} target="_blank" rel="noopener noreferrer">Discord ↗</a>
        </div>
        <div className="ny-cards">
          {highlights.map(({ label, to }) => (
            <Link to={to} key={to}><span aria-hidden="true" /><strong>{label}</strong></Link>
          ))}
        </div>
      </section>
    </>
  )
}
