import { useMemo, useState } from 'react'
import { royalAssets } from '../assets/royalAssets'
import BattlePassRewardCard from '../features/battle-pass/components/BattlePassRewardCard'
import {
  createBattlePassRewards,
  mockBattlePassPremiumPrice,
  mockBattlePassProgress,
} from '../features/battle-pass/data/battlePassRewards'
import type {
  BattlePassReward,
  BattlePassRewardKind,
  BattlePassRewardState,
  BattlePassTrack,
} from '../features/battle-pass/types/battlePassTypes'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'

const rewardImages: Record<BattlePassRewardKind, string> = {
  blueCrystal: royalAssets.crystals.blue,
  chest: royalAssets.rewards.chest,
  coins: royalAssets.rewards.coins,
  goldCrystal: royalAssets.crystals.gold,
  item: royalAssets.rewards.item,
  purpleCrystal: royalAssets.crystals.purple,
}

function getSeasonName() {
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(new Date())
}

function getRewardKey(reward: BattlePassReward) {
  return `${reward.track}-${reward.level}`
}

function getRewardState(
  reward: BattlePassReward,
  currentLevel: number,
  premiumActive: boolean,
  claimedRewards: ReadonlySet<string>,
): BattlePassRewardState {
  const key = getRewardKey(reward)
  if (claimedRewards.has(key)) return 'claimed'

  if (reward.track === 'premium' && !premiumActive) {
    return reward.level <= currentLevel ? 'premium-required' : 'locked'
  }

  if (reward.level <= currentLevel) return 'available'
  return 'locked'
}

export default function UserBattlePass() {
  const { t } = useTranslation()
  const rewards = useMemo(createBattlePassRewards, [])
  const seasonName = useMemo(getSeasonName, [])
  const [activeTrack, setActiveTrack] = useState<BattlePassTrack>('free')
  const [premiumActive, setPremiumActive] = useState(false)
  const [claimedRewards, setClaimedRewards] = useState<Set<string>>(
    () => new Set(['free-1', 'free-2', 'free-3', 'free-4', 'free-5', 'free-6', 'free-7']),
  )
  const [message, setMessage] = useState('')
  const currentRewards = rewards[activeTrack]
  const levelProgress = Math.round((mockBattlePassProgress.currentLevelXp / mockBattlePassProgress.xpPerLevel) * 100)
  const dailyProgress = Math.round((mockBattlePassProgress.dailyXp / mockBattlePassProgress.dailyXpLimit) * 100)

  function getRewardName(reward: BattlePassReward) {
    return t.battlePass.rewards[reward.nameKey] ?? reward.nameKey
  }

  function getStateLabel(state: BattlePassRewardState) {
    return t.battlePass.states[state]
  }

  function handleActivatePremium() {
    // TODO: substituir ativacao mockada pelo fluxo real de pagamento e entitlement da temporada.
    setPremiumActive(true)
    setMessage(t.battlePass.premiumDemoMessage)
  }

  function handleClaim(reward: BattlePassReward) {
    const key = getRewardKey(reward)
    if (claimedRewards.has(key)) return

    setClaimedRewards((current) => {
      const next = new Set(current)
      next.add(key)
      return next
    })
    setMessage(t.battlePass.claimSuccess.replace('{level}', String(reward.level)))
  }

  return (
    <AuthenticatedLayout hideHeader title={t.battlePass.title} subtitle={t.battlePass.layoutSubtitle}>
      <main className="battle-pass-page">
        <section className="battle-pass-hero">
          <div className="battle-pass-hero-copy">
            <p className="battle-pass-kicker">{t.battlePass.kicker}</p>
            <h1>{t.battlePass.title}</h1>
            <p>{t.battlePass.subtitle}</p>
            <strong>{seasonName}</strong>
          </div>
          <img className="battle-pass-hero-art" src={royalAssets.crystals.gold} alt="" />
          <div className="battle-pass-progress-panel">
            <div>
              <span>{t.battlePass.currentLevel}</span>
              <strong>{mockBattlePassProgress.currentLevel}</strong>
            </div>
            <div>
              <span>{t.battlePass.levelXp}</span>
              <strong>
                {mockBattlePassProgress.currentLevelXp} / {mockBattlePassProgress.xpPerLevel} XP
              </strong>
              <div className="battle-pass-progress-track" aria-hidden="true">
                <span style={{ width: `${levelProgress}%` }} />
              </div>
            </div>
            <div>
              <span>{t.battlePass.dailyXp}</span>
              <strong>
                {mockBattlePassProgress.dailyXp} / {mockBattlePassProgress.dailyXpLimit} XP
              </strong>
              <div className="battle-pass-progress-track battle-pass-progress-track--crystal" aria-hidden="true">
                <span style={{ width: `${dailyProgress}%` }} />
              </div>
            </div>
          </div>
        </section>

        <div className="battle-pass-message" aria-live="polite">
          {message}
        </div>

        {!premiumActive ? (
          <section className="battle-pass-premium-banner" aria-labelledby="premium-banner-title">
            <img src={royalAssets.rewards.chest} alt="" />
            <div>
              <p className="battle-pass-kicker">Premium</p>
              <h2 id="premium-banner-title">{t.battlePass.premiumTitle}</h2>
              <p>{t.battlePass.premiumText}</p>
              <strong>{mockBattlePassPremiumPrice}</strong>
            </div>
            <button type="button" onClick={handleActivatePremium}>
              {t.battlePass.activatePremium}
            </button>
          </section>
        ) : (
          <section className="battle-pass-premium-active">{t.battlePass.premiumActive}</section>
        )}

        <section className="battle-pass-tabs" aria-label={t.battlePass.tabsLabel}>
          <div role="tablist" aria-label={t.battlePass.tabsLabel}>
            {(['free', 'premium'] as const).map((track) => (
              <button
                aria-selected={activeTrack === track}
                className={activeTrack === track ? 'battle-pass-tab battle-pass-tab--active' : 'battle-pass-tab'}
                key={track}
                onClick={() => setActiveTrack(track)}
                role="tab"
                type="button"
              >
                {track === 'free' ? t.battlePass.freeTab : t.battlePass.premiumTab}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="battle-pass-reward-grid" aria-label={activeTrack === 'free' ? t.battlePass.freeTab : t.battlePass.premiumTab}>
            {currentRewards.map((reward) => {
              const state = getRewardState(
                reward,
                mockBattlePassProgress.currentLevel,
                premiumActive,
                claimedRewards,
              )

              return (
                <BattlePassRewardCard
                  claimLabel={t.battlePass.claim}
                  image={rewardImages[reward.kind]}
                  key={getRewardKey(reward)}
                  levelLabel={t.battlePass.levelLabel}
                  name={getRewardName(reward)}
                  onClaim={handleClaim}
                  reward={reward}
                  state={state}
                  stateLabel={getStateLabel(state)}
                />
              )
            })}
          </div>
        </section>

        <section className="battle-pass-info" aria-labelledby="battle-pass-info-title">
          {/* TODO: o XP real vira das quests registradas no banco do jogo. */}
          <h2 id="battle-pass-info-title">{t.battlePass.infoTitle}</h2>
          <ul>
            {t.battlePass.infoItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </main>
    </AuthenticatedLayout>
  )
}
