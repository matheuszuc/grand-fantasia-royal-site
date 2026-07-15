import type { BattlePassReward, BattlePassRewardState } from '../types/battlePassTypes'

type BattlePassRewardCardProps = {
  claimLabel: string
  image: string
  levelLabel: string
  name: string
  onClaim: (reward: BattlePassReward) => void
  reward: BattlePassReward
  state: BattlePassRewardState
  stateLabel: string
}

export default function BattlePassRewardCard({
  claimLabel,
  image,
  levelLabel,
  name,
  onClaim,
  reward,
  state,
  stateLabel,
}: BattlePassRewardCardProps) {
  const canClaim = state === 'available'

  return (
    <article className={`battle-pass-reward-card battle-pass-reward-card--${state}`}>
      <div className="battle-pass-reward-level">
        <span>{levelLabel}</span>
        <strong>{reward.level}</strong>
      </div>
      <img className="battle-pass-reward-image" src={image} alt="" />
      <h3>{name}</h3>
      <p>x{reward.quantity.toLocaleString('pt-BR')}</p>
      <span className="battle-pass-reward-state">{stateLabel}</span>
      {canClaim && (
        <button type="button" onClick={() => onClaim(reward)}>
          {claimLabel}
        </button>
      )}
    </article>
  )
}
