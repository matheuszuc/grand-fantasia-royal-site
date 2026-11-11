import { daysUntilChristmas } from '../../config/season'
import { useTranslation } from '../../i18n'

// Selo "Faltam N dias para o Natal"; no dia 25 vira "Feliz Natal" e depois
// "Boas festas". A conta roda no navegador de quem acessa, com o relogio e o
// fuso do proprio visitante; o horario do servidor (VPS) nao interfere.
export default function ChristmasCountdown({ className }: { className?: string }) {
  const { t } = useTranslation()
  const days = daysUntilChristmas()
  const copy = t.season.christmas
  const label = days === null ? copy.holidays : days === 0 ? copy.today : days === 1 ? copy.countdownOne : copy.countdown.replace('{days}', String(days))

  return (
    <p className={className}>
      <span aria-hidden="true" className="gfr-countdown-flake">❄</span>
      {label}
    </p>
  )
}
