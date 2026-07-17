import { useCallback, useEffect, useMemo, useState } from 'react'
import { royalAssets } from '../assets/royalAssets'
import BattlePassRewardCard from '../features/battle-pass/components/BattlePassRewardCard'
import {
  claimBattlePassReward,
  createBattlePassPremiumOrder,
  getBattlePassStatus,
  startBattlePass,
} from '../features/battle-pass/battlePassApi'
import { createBattlePassPreviewRewards } from '../features/battle-pass/data/battlePassSeasonPreview'
import { connectDiscord } from '../features/integrations/discordIntegrationApi'
import type {
  BattlePassReward,
  BattlePassRewardState,
  BattlePassStatus,
  BattlePassTrack,
} from '../features/battle-pass/types/battlePassTypes'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { ApiError } from '../services/api'

function getSeasonName(status: BattlePassStatus | null) {
  const date = status?.season.startsAt ? new Date(status.season.startsAt) : new Date()
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(date)
}

function hasCompleteRewards(rewards: BattlePassReward[]) {
  return rewards.length >= 25
}

function applyPreviewState(reward: BattlePassReward, status: BattlePassStatus | null): BattlePassReward {
  if (!status) return reward

  const discordLinked = status.requirements.discordLinked
  const gameAccountLinked = status.requirements.gameAccountLinked
  const started = status.started
  const reachedLevel = reward.level <= status.progress.currentLevel
  const premiumRequired = reward.track === 'premium' && !status.premiumActive

  if (!gameAccountLinked) {
    return { ...reward, state: 'locked', claimBlockedReason: 'game-account-required' }
  }

  if (!discordLinked) {
    return {
      ...reward,
      state: premiumRequired ? 'premium-required' : reachedLevel ? 'available' : 'locked',
      claimBlockedReason: 'discord-required',
    }
  }

  if (!started) {
    return { ...reward, state: premiumRequired ? 'premium-required' : 'locked', claimBlockedReason: 'not-started' }
  }

  if (premiumRequired) {
    return { ...reward, state: reachedLevel ? 'premium-required' : 'locked', claimBlockedReason: 'premium-required' }
  }

  if (!reachedLevel) {
    return { ...reward, state: 'locked', claimBlockedReason: 'level-locked' }
  }

  return { ...reward, state: 'available', claimBlockedReason: 'none' }
}

export default function UserBattlePass() {
  const { t } = useTranslation()
  const [activeTrack, setActiveTrack] = useState<BattlePassTrack>('free')
  const [status, setStatus] = useState<BattlePassStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isStarting, setIsStarting] = useState(false)
  const [isBuyingPremium, setIsBuyingPremium] = useState(false)
  const [claimingKey, setClaimingKey] = useState('')
  const [message, setMessage] = useState('')
  const [loadError, setLoadError] = useState(false)
  const previewRewards = useMemo(createBattlePassPreviewRewards, [])
  const seasonName = useMemo(() => getSeasonName(status), [status])
  const displayRewardsFree = useMemo(
    () =>
      hasCompleteRewards(status?.rewardsFree ?? [])
        ? status?.rewardsFree ?? []
        : previewRewards.free.map((reward) => applyPreviewState(reward, status)),
    [previewRewards.free, status],
  )
  const displayRewardsPremium = useMemo(
    () =>
      hasCompleteRewards(status?.rewardsPremium ?? [])
        ? status?.rewardsPremium ?? []
        : previewRewards.premium.map((reward) => applyPreviewState(reward, status)),
    [previewRewards.premium, status],
  )
  const currentRewards = activeTrack === 'free' ? displayRewardsFree : displayRewardsPremium
  const progress = status?.progress
  const levelProgress = Math.round(((progress?.currentLevelXp ?? 0) / (progress?.xpPerLevel ?? 100)) * 100)
  const dailyProgress = Math.round(((progress?.dailyXp ?? 0) / (progress?.dailyXpLimit ?? 100)) * 100)

  const loadBattlePass = useCallback(async () => {
    setLoadError(false)

    try {
      setStatus(await getBattlePassStatus())
    } catch (error) {
      setLoadError(true)
      if (error instanceof ApiError && error.code === 'BATTLE_PASS_CATALOG_INCOMPLETE') {
        setMessage(t.battlePass.catalogIncomplete)
      }
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBattlePass()
  }, [loadBattlePass])

  function getStateLabel(state: BattlePassRewardState) {
    return t.battlePass.states[state]
  }

  async function handleStart() {
    if (status && !status.requirements.discordLinked) {
      connectDiscord('battle-pass')
      return
    }

    setIsStarting(true)
    setMessage('')

    try {
      setStatus(await startBattlePass())
      setMessage(t.battlePass.startedSuccess)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'DISCORD_NOT_LINKED') {
        setMessage(t.battlePass.discordRequired)
      } else {
        setMessage(t.battlePass.startError)
      }
    } finally {
      setIsStarting(false)
    }
  }

  async function handleActivatePremium() {
    setIsBuyingPremium(true)
    setMessage('')

    try {
      const response = await createBattlePassPremiumOrder()
      if (response.status) {
        setStatus(response.status)
      }
      setMessage(t.battlePass.premiumUnavailable)
    } catch {
      setMessage(t.battlePass.premiumUnavailable)
    } finally {
      setIsBuyingPremium(false)
    }
  }

  async function handleClaim(reward: BattlePassReward) {
    if (reward.claimBlockedReason === 'discord-required') {
      connectDiscord('battle-pass')
      return
    }

    const key = `${reward.track}-${reward.level}`
    setClaimingKey(key)
    setMessage('')

    try {
      const result = await claimBattlePassReward(reward.level, reward.track)
      setStatus(result.status)
      setMessage(t.battlePass.claimSuccess.replace('{level}', String(reward.level)))
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'DISCORD_NOT_LINKED') setMessage(t.battlePass.claimDiscordRequired)
        else if (error.code === 'BATTLE_PASS_NOT_STARTED') setMessage(t.battlePass.notStarted)
        else if (error.code === 'BATTLE_PASS_PREMIUM_REQUIRED') setMessage(t.battlePass.premiumRequired)
        else setMessage(error.message)
      } else {
        setMessage(t.battlePass.claimError)
      }
    } finally {
      setClaimingKey('')
    }
  }

  function getActionBlockedLabel(reward: BattlePassReward) {
    if (reward.claimBlockedReason === 'discord-required') return t.battlePass.discordRequired
    if (reward.claimBlockedReason === 'not-started') return t.battlePass.notStartedAction
    if (reward.claimBlockedReason === 'premium-required') return t.battlePass.premiumRequired
    if (reward.claimBlockedReason === 'game-account-required') return t.battlePass.gameAccountRequired
    return t.battlePass.locked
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
              <strong>{progress?.currentLevel ?? 1}</strong>
            </div>
            <div>
              <span>{t.battlePass.levelXp}</span>
              <strong>
                {progress?.currentLevelXp ?? 0} / {progress?.xpPerLevel ?? 100} XP
              </strong>
              <div className="battle-pass-progress-track" aria-hidden="true">
                <span style={{ width: `${levelProgress}%` }} />
              </div>
            </div>
            <div>
              <span>{t.battlePass.dailyXp}</span>
              <strong>
                {progress?.dailyXp ?? 0} / {progress?.dailyXpLimit ?? 100} XP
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

        {isLoading && <div className="battle-pass-message">{t.battlePass.loading}</div>}
        {loadError && (
          <div className="battle-pass-message">
            <button type="button" onClick={() => void loadBattlePass()}>
              {t.battlePass.retry}
            </button>
          </div>
        )}

        {status && !status.requirements.discordLinked && (
          <section className="battle-pass-blocker">
            <h2>{t.battlePass.connectDiscordTitle}</h2>
            <p>{t.battlePass.connectDiscordText}</p>
            <button type="button" onClick={() => connectDiscord('battle-pass')}>
              {t.battlePass.connectDiscord}
            </button>
          </section>
        )}

        {status && !status.started && (
          <section className="battle-pass-blocker">
            <h2>{t.battlePass.notStarted}</h2>
            <p>{status.requirements.discordLinked ? t.battlePass.startDescription : t.battlePass.startRequiresDiscord}</p>
            <button type="button" disabled={isStarting} onClick={() => void handleStart()}>
              {!status.requirements.discordLinked ? t.battlePass.connectDiscord : isStarting ? t.battlePass.starting : t.battlePass.start}
            </button>
          </section>
        )}

        {!status?.premiumActive ? (
          <section className="battle-pass-premium-banner" aria-labelledby="premium-banner-title">
            <img src={royalAssets.rewards.chest} alt="" />
            <div>
              <p className="battle-pass-kicker">Premium</p>
              <h2 id="premium-banner-title">{t.battlePass.premiumTitle}</h2>
              <p>{t.battlePass.premiumText}</p>
              <strong>{t.battlePass.premiumPending}</strong>
            </div>
            <button
              type="button"
              disabled={Boolean(status && (!status.started || isBuyingPremium))}
              onClick={() => {
                if (!status?.requirements.discordLinked) {
                  connectDiscord('battle-pass')
                  return
                }
                void handleActivatePremium()
              }}
            >
              {isBuyingPremium ? t.battlePass.loading : t.battlePass.activatePremium}
            </button>
          </section>
        ) : status?.premiumActive ? (
          <section className="battle-pass-premium-active">{t.battlePass.premiumActive}</section>
        ) : null}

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
            {currentRewards.map((reward) => (
                <BattlePassRewardCard
                  claimLabel={t.battlePass.claim}
                  connectDiscordLabel={t.battlePass.connectDiscord}
                  disabledActionLabel={getActionBlockedLabel(reward)}
                  gameAccountRequiredLabel={t.battlePass.gameAccountRequired}
                  image={reward.iconUrl ?? royalAssets.rewards.item}
                  isClaiming={claimingKey === `${reward.track}-${reward.level}`}
                  key={`${reward.track}-${reward.level}`}
                  levelLabel={t.battlePass.levelLabel}
                  name={reward.name}
                  onClaim={(nextReward) => void handleClaim(nextReward)}
                  onConnectDiscord={() => connectDiscord('battle-pass')}
                  reward={reward}
                  state={reward.state}
                  stateLabel={getStateLabel(reward.state)}
                />
            ))}
          </div>
        </section>

        <section className="battle-pass-info" aria-labelledby="battle-pass-info-title">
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
