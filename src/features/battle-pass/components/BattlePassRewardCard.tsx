import type { BattlePassReward, BattlePassRewardState } from '../types/battlePassTypes'

type BattlePassRewardCardProps = {
  claimLabel: string
  connectDiscordLabel: string
  disabledActionLabel: string
  gameAccountRequiredLabel: string
  image: string
  isClaiming?: boolean
  levelLabel: string
  name: string
  onClaim: (reward: BattlePassReward) => void
  onConnectDiscord: () => void
  reward: BattlePassReward
  state: BattlePassRewardState
  stateLabel: string
}

export default function BattlePassRewardCard({
  claimLabel,
  connectDiscordLabel,
  disabledActionLabel,
  gameAccountRequiredLabel,
  image,
  isClaiming = false,
  levelLabel,
  name,
  onClaim,
  onConnectDiscord,
  reward,
  state,
  stateLabel,
}: BattlePassRewardCardProps) {
  const canClaim = state === 'available' && reward.claimBlockedReason === 'none'
  const canConnectDiscord = state === 'available' && reward.claimBlockedReason === 'discord-required'
  const blockedLabel = reward.claimBlockedReason === 'game-account-required' ? gameAccountRequiredLabel : disabledActionLabel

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
        <button type="button" disabled={isClaiming} onClick={() => onClaim(reward)}>
          {claimLabel}
        </button>
      )}
      {canConnectDiscord && (
        <button type="button" disabled={isClaiming} onClick={onConnectDiscord}>
          {connectDiscordLabel}
        </button>
      )}
      {!canClaim && !canConnectDiscord && state !== 'claimed' && (
        <button type="button" disabled>
          {blockedLabel}
        </button>
      )}
    </article>
  )
}
