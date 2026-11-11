import { daysUntilChristmas } from '../../config/season'
import { useTranslation } from '../../i18n'

// Selo "Faltam N dias para o Natal"; no dia 25 vira "Feliz Natal" e, ate o fim
// da temporada, "Boas festas".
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
