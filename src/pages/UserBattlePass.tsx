import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { royalAssets } from '../assets/royalAssets'
import BattlePassRewardCard from '../features/battle-pass/components/BattlePassRewardCard'
import {
  claimBattlePassReward,
  createBattlePassPremiumOrder,
  getBattlePassPendingPremiumOrder,
  getBattlePassStatus,
  startBattlePass,
} from '../features/battle-pass/battlePassApi'
import {
  connectDiscord,
  getDiscordConnectionResultMessage,
} from '../features/integrations/discordIntegrationApi'
import type {
  BattlePassReward,
  BattlePassRewardState,
  BattlePassStatus,
  BattlePassTrack,
} from '../features/battle-pass/types/battlePassTypes'
import PixPaymentModal from '../features/store/components/PixPaymentModal'
import { formatCurrencyFromCents } from '../data/storePackages'
import type { CreateOrderResponse } from '../features/store/services/storeApi'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { ApiError } from '../services/api'

// Codes the backend throws when the active Pix provider itself is
// misconfigured or unreachable — a temporary infrastructure failure, not the
// purchase feature being unavailable. Kept separate from premiumUnavailable
// so users aren't told the feature is disabled when it's actually working.
const PAYMENT_PROVIDER_ERROR_CODES = new Set([
  'PAYMENT_PROVIDER_UNAVAILABLE',
  'WOOVI_NOT_CONFIGURED',
  'WOOVI_TIMEOUT',
  'WOOVI_CHARGE_CREATION_FAILED',
  'WOOVI_RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
])

type PremiumPurchaseState = 'none' | 'pending' | 'held' | 'unavailable'

function getSeasonName(status: BattlePassStatus | null) {
  const date = status?.season.startsAt ? new Date(status.season.startsAt) : new Date()
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(date)
}

export default function UserBattlePass() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [activeTrack, setActiveTrack] = useState<BattlePassTrack>('free')
  const [status, setStatus] = useState<BattlePassStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isStarting, setIsStarting] = useState(false)
  const [isBuyingPremium, setIsBuyingPremium] = useState(false)
  const [premiumOrder, setPremiumOrder] = useState<CreateOrderResponse | null>(null)
  // Pix Premium ainda pagavel, recuperado do backend: reabre o mesmo QR Code em vez
  // de gerar outra cobranca.
  const [pendingPremiumOrder, setPendingPremiumOrder] = useState<CreateOrderResponse | null>(null)
  const [premiumPurchaseState, setPremiumPurchaseState] = useState<PremiumPurchaseState>('none')
  const [claimingKey, setClaimingKey] = useState('')
  const [message, setMessage] = useState('')
  const [loadError, setLoadError] = useState(false)
  const seasonName = useMemo(() => getSeasonName(status), [status])
  const displayRewardsFree = status?.rewardsFree ?? []
  const displayRewardsPremium = status?.rewardsPremium ?? []
  const premiumVisible = Boolean(status?.premiumActive || status?.premiumPurchaseEnabled)
  const currentRewards = activeTrack === 'free' ? displayRewardsFree : displayRewardsPremium
  const progress = status?.progress
  const isCatalogIncomplete = status ? !status.catalog.complete : false
  const premiumPriceLabel = status?.premiumPrice
    ? formatCurrencyFromCents(status.premiumPrice.amountCents, status.premiumPrice.currency)
    : null
  const levelProgress = Math.round(((progress?.currentLevelXp ?? 0) / (progress?.xpPerLevel ?? 100)) * 100)

  const loadBattlePass = useCallback(async () => {
    setLoadError(false)

    try {
      const nextStatus = await getBattlePassStatus()
      setStatus(nextStatus)
    } catch (error) {
      setLoadError(true)
      if (
        error instanceof ApiError &&
        (error.code === 'BATTLE_PASS_CATALOG_INCOMPLETE' || error.code === 'BATTLE_PASS_CATALOG_NOT_INITIALIZED')
      ) {
        setMessage(t.battlePass.catalogIncomplete)
      }
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBattlePass()
  }, [loadBattlePass])

  const shouldCheckPendingPremium = Boolean(
    status?.premiumPurchaseEnabled && status.started && !status.premiumActive,
  )

  const loadPendingPremiumOrder = useCallback(async () => {
    try {
      const pending = await getBattlePassPendingPremiumOrder()
      setPendingPremiumOrder(pending.state === 'pending' ? pending.order : null)
      setPremiumPurchaseState(
        pending.state === 'pending' || pending.state === 'held' || pending.state === 'unavailable'
          ? pending.state
          : 'none',
      )
      if (pending.state === 'active') void loadBattlePass()
    } catch {
      setPremiumPurchaseState('unavailable')
    }
  }, [loadBattlePass])

  useEffect(() => {
    if (shouldCheckPendingPremium) void loadPendingPremiumOrder()
  }, [shouldCheckPendingPremium, loadPendingPremiumOrder])

  useEffect(() => {
    const result = searchParams.get('discord')

    if (!result) return

    setMessage(getDiscordConnectionResultMessage(result, t.integrations))
    navigate('/painel/passe-de-batalha', { replace: true })
  }, [navigate, searchParams, t])

  useEffect(() => {
    if (!premiumVisible && activeTrack === 'premium') setActiveTrack('free')
  }, [activeTrack, premiumVisible])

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
    setMessage('')

    // Pix pendente recuperado: reabre a mesma cobranca, sem nova requisicao.
    if (pendingPremiumOrder) {
      setPremiumOrder(pendingPremiumOrder)
      return
    }

    setIsBuyingPremium(true)

    try {
      // O backend decide se reaproveita uma cobranca pendente ou cria uma nova.
      const order = await createBattlePassPremiumOrder()
      setPremiumOrder(order)
      setPendingPremiumOrder(order)
      setPremiumPurchaseState('pending')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'BATTLE_PASS_PREMIUM_ALREADY_ACTIVE') {
        setMessage(t.battlePass.premiumActive)
        void loadBattlePass()
      } else if (error instanceof ApiError && error.code === 'BATTLE_PASS_PREMIUM_PAYMENT_HELD') {
        setPremiumPurchaseState('held')
        setMessage(t.battlePass.premiumPaymentHeld)
      } else if (error instanceof ApiError && error.code === 'BATTLE_PASS_PREMIUM_PAYMENT_CHECK_UNAVAILABLE') {
        setPremiumPurchaseState('unavailable')
        setMessage(t.battlePass.premiumPaymentCheckUnavailable)
      } else if (error instanceof ApiError && error.code === 'CONFLICT') {
        setMessage(t.battlePass.premiumProcessing)
      } else if (error instanceof ApiError && error.code === 'GAME_ACCOUNT_NOT_LINKED') {
        setMessage(t.battlePass.gameAccountRequired)
      } else if (error instanceof ApiError && error.code && PAYMENT_PROVIDER_ERROR_CODES.has(error.code)) {
        setMessage(t.battlePass.premiumProviderUnavailable)
      } else {
        setMessage(t.battlePass.premiumUnavailable)
      }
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

  if (status?.available === false) {
    return (
      <AuthenticatedLayout hideHeader title={t.battlePass.title} subtitle={t.battlePass.layoutSubtitle}>
        <main className="battle-pass-page">
          <section className="battle-pass-blocker" role="status">
            <h1>{t.battlePass.title}</h1>
            <p>{t.battlePass.maintenance}</p>
          </section>
        </main>
      </AuthenticatedLayout>
    )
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

        {isCatalogIncomplete && !loadError && (
          <div className="battle-pass-message">
            {t.battlePass.catalogIncomplete}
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

        {status && premiumVisible && !status.premiumActive ? (
          <section className="battle-pass-premium-banner" aria-labelledby="premium-banner-title">
            <img src={royalAssets.rewards.chest} alt="" />
            <div>
              <p className="battle-pass-kicker">Premium</p>
              <h2 id="premium-banner-title">{t.battlePass.premiumTitle}</h2>
              <p>{t.battlePass.premiumText}</p>
              {premiumPriceLabel ? (
                <p className="battle-pass-premium-price">
                  <span>{t.battlePass.premiumPriceLabel}</span>
                  <strong>{premiumPriceLabel}</strong>
                </p>
              ) : null}
              <strong>
                {premiumPurchaseState === 'pending'
                  ? t.battlePass.premiumPendingPayment
                  : premiumPurchaseState === 'held'
                    ? t.battlePass.premiumPaymentHeld
                    : premiumPurchaseState === 'unavailable'
                      ? t.battlePass.premiumPaymentCheckUnavailable
                      : t.battlePass.premiumPending}
              </strong>
            </div>
            <button
              type="button"
              disabled={Boolean(
                status && (!status.started || isBuyingPremium || premiumPurchaseState === 'held'),
              )}
              onClick={() => {
                if (!status?.requirements.discordLinked) {
                  connectDiscord('battle-pass')
                  return
                }
                void handleActivatePremium()
              }}
            >
              {isBuyingPremium
                ? t.battlePass.loading
                : pendingPremiumOrder
                  ? t.battlePass.premiumResumePayment
                  : t.battlePass.buyPremium}
            </button>
          </section>
        ) : status?.premiumActive ? (
          <section className="battle-pass-premium-active">{t.battlePass.premiumActive}</section>
        ) : null}

        <section className="battle-pass-tabs" aria-label={t.battlePass.tabsLabel}>
          <div role="tablist" aria-label={t.battlePass.tabsLabel}>
            {(['free', ...(premiumVisible ? ['premium'] : [])] as BattlePassTrack[]).map((track) => (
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

        {premiumOrder && (
          <PixPaymentModal
            kicker="Premium"
            onClose={() => {
              setPremiumOrder(null)
              // A cobranca continua valida: o jogador pode retomar pelo banner.
              if (shouldCheckPendingPremium) void loadPendingPremiumOrder()
            }}
            onPaid={() => {
              setPendingPremiumOrder(null)
              setPremiumPurchaseState('none')
              setMessage(t.battlePass.premiumActive)
              void loadBattlePass()
            }}
            order={premiumOrder}
            summaryRows={[
              { label: t.battlePass.premiumTitle, value: seasonName },
              {
                label: t.store.valueLabel,
                value: formatCurrencyFromCents(premiumOrder.order.amountCents, premiumOrder.order.currency),
              },
            ]}
          />
        )}
      </main>
    </AuthenticatedLayout>
  )
}
