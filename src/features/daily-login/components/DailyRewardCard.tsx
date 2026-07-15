import type { DailyReward } from '../types/dailyLoginTypes'

type DailyRewardCardProps = {
  claimLabel: string
  dayLabel: string
  image: string
  name: string
  onClaim: (day: number) => void
  reward: DailyReward
  stateLabel: string
}

function padDay(day: number) {
  return String(day).padStart(2, '0')
}

export default function DailyRewardCard({
  claimLabel,
  dayLabel,
  image,
  name,
  onClaim,
  reward,
  stateLabel,
}: DailyRewardCardProps) {
  const isAvailable = reward.state === 'available'
  const isClaimed = reward.state === 'claimed'

  return (
    <article className={`daily-login-reward-card daily-login-reward-card--${reward.state}`}>
      <div className="daily-login-reward-top">
        <span>{dayLabel} {padDay(reward.day)}</span>
        <strong aria-hidden="true">{isClaimed ? '\u2713' : reward.state === 'locked' ? '\ud83d\udd12' : '\u2726'}</strong>
      </div>
      <img className="daily-login-reward-image" src={image} alt="" />
      <h3>{name}</h3>
      <p>x{reward.quantity.toLocaleString('pt-BR')}</p>
      <span className="daily-login-reward-state">{stateLabel}</span>
      {isAvailable && (
        <button type="button" onClick={() => onClaim(reward.day)}>
          {claimLabel}
        </button>
      )}
    </article>
  )
}
