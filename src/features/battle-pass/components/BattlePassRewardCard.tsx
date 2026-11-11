import { ACTIVE_SEASON } from '../../../config/season'
import type { BattlePassReward, BattlePassRewardState } from '../types/battlePassTypes'

// Imagem SVG nao enxerga as variaveis CSS da pagina, entao a cor do fundo vem daqui.
const FALLBACK_TILE_COLOR = ACTIVE_SEASON === 'christmas' ? '#14392a' : '#2a1830'

// Inline SVG placeholder shown when a reward icon fails to load (e.g. the item's
// .png was never converted from the game's .dds). Using a data URI guarantees the
// fallback itself never 404s, so the card never renders a broken-image glyph.
const REWARD_ICON_FALLBACK =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">' +
      `<rect width="64" height="64" rx="10" fill="${FALLBACK_TILE_COLOR}"/>` +
      '<circle cx="32" cy="32" r="16" fill="none" stroke="#c9a24b" stroke-width="3"/>' +
      '<text x="32" y="39" font-family="sans-serif" font-size="18" font-weight="700" ' +
      'fill="#c9a24b" text-anchor="middle">?</text>' +
      '</svg>',
  )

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
      <img
        className="battle-pass-reward-image"
        src={image}
        alt=""
        onError={(event) => {
          const target = event.currentTarget
          if (target.src === REWARD_ICON_FALLBACK) return
          target.src = REWARD_ICON_FALLBACK
        }}
      />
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
