import type { DailyReward } from '../types/dailyLoginTypes'

type DailyRewardCardProps = {
  claimLabel: string
  claimingLabel: string
  dayLabel: string
  disabled?: boolean
  fallbackImage: string
  isClaiming?: boolean
  name: string
  quantityLabel: string
  onClaim: (day: number) => void
  reward: DailyReward
  stateLabel: string
}

function padDay(day: number) {
  return String(day).padStart(2, '0')
}

export default function DailyRewardCard({
  claimLabel,
  claimingLabel,
  dayLabel,
  disabled = false,
  fallbackImage,
  isClaiming = false,
  name,
  quantityLabel,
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
      <img className="daily-login-reward-image" src={reward.iconUrl ?? fallbackImage} alt="" />
      <h3>{name}</h3>
      <p>{quantityLabel.replace('{qty}', reward.quantity.toLocaleString('pt-BR'))}</p>
      <span className="daily-login-reward-state">{stateLabel}</span>
      {isAvailable && (
        <button type="button" disabled={disabled || isClaiming} onClick={() => onClaim(reward.day)}>
          {isClaiming ? claimingLabel : claimLabel}
        </button>
      )}
    </article>
  )
}
