import { useEffect, useState } from 'react'
import { getRoyal2027Countdown } from '../../config/season'
import { useTranslation } from '../../i18n'

const pad = (n: number) => String(n).padStart(2, '0')

export function Royal2027Countdown() {
  const { t } = useTranslation()
  const copy = t.season.royal2027
  const [countdown, setCountdown] = useState(() => getRoyal2027Countdown())

  useEffect(() => {
    const update = () => setCountdown(getRoyal2027Countdown())
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [])

  if (countdown.remainingMs <= 0) return null

  const units = [
    { value: `${pad(countdown.days)}d`, label: copy.days },
    { value: `${pad(countdown.hours)}h`, label: copy.hours },
    { value: `${pad(countdown.minutes)}m`, label: copy.minutes },
    { value: `${pad(countdown.seconds)}s`, label: copy.seconds },
  ]

  return (
    <div className="r27-countdown-bar" role="status" aria-live="off">
      <div className="r27-countdown-inner">
        <span className="r27-countdown-label">
          <i className="bx bx-time-five" aria-hidden="true" />
          {countdown.isNewYearDay ? copy.countdownNewYearDay : copy.countdownLabel}
        </span>
        <div className="r27-countdown-units">
          {units.map((unit, index) => (
            <div className="r27-countdown-segment" key={unit.label}>
              {index > 0 && <span className="r27-countdown-sep" aria-hidden="true">:</span>}
              <div className="r27-countdown-box">
                <strong>{unit.value}</strong>
                <span>{unit.label}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
