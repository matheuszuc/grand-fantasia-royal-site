import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { royalAssets } from '../assets/royalAssets'
import { useAuth } from '../contexts/AuthContext'
import {
  claimDailyLoginReward,
  registerDailyLoginVisitOnce,
  type DailyLoginStatus,
} from '../features/daily-login/dailyLoginApi'
import DailyRewardCard from '../features/daily-login/components/DailyRewardCard'
import type { DailyRewardState } from '../features/daily-login/types/dailyLoginTypes'
import {
  connectDiscord,
  getDiscordConnectionResultMessage,
} from '../features/integrations/discordIntegrationApi'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { ApiError, getApiErrorMessage } from '../services/api'

const DAILY_TOTAL = 30

function getSeasonMonth(startsAt?: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(startsAt ? new Date(startsAt) : new Date())
}

function getRewardStateLabel(state: DailyRewardState, labels: Record<DailyRewardState, string>) {
  return labels[state]
}

export default function UserDailyLogin() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [status, setStatus] = useState<DailyLoginStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [claimingDay, setClaimingDay] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const rewards = status?.rewards ?? []
  const availableReward = rewards.find((reward) => reward.state === 'available')
  const unlockedCount = status?.progress.currentDay ?? 0
  const totalDays = status?.progress.totalDays ?? DAILY_TOTAL
  const progressPercent = Math.round((unlockedCount / totalDays) * 100)
  const seasonMonth = useMemo(() => getSeasonMonth(status?.season.startsAt), [status?.season.startsAt])
  const discordLinked = status?.requirements.discordLinked ?? false

  const loadDailyLogin = useCallback(async () => {
    if (!user) return

    setIsLoading(true)
    setLoadError('')

    try {
      const nextStatus = await registerDailyLoginVisitOnce(user.id)
      setStatus(nextStatus)
    } catch (error) {
      setLoadError(getApiErrorMessage(error))
    } finally {
      setIsLoading(false)
    }
  }, [user])

  useEffect(() => {
    void loadDailyLogin()
  }, [loadDailyLogin])

  useEffect(() => {
    const result = searchParams.get('discord')

    if (!result) return

    setMessage(getDiscordConnectionResultMessage(result, t.integrations))
    navigate('/painel/login-diario', { replace: true })
  }, [navigate, searchParams, t])

  function getClaimErrorMessage(error: unknown) {
    if (error instanceof ApiError) {
      if (error.code === 'GAME_ACCOUNT_NOT_LINKED') return t.dailyLogin.errors.gameAccountNotLinked
      if (error.code === 'DISCORD_NOT_LINKED') return t.dailyLogin.errors.discordNotLinked
      if (error.code === 'DAILY_LOGIN_ALREADY_CLAIMED') return t.dailyLogin.errors.alreadyClaimed
      if (error.code === 'DAILY_LOGIN_REWARD_LOCKED') return t.dailyLogin.errors.rewardLocked
      if (error.code === 'DAILY_LOGIN_SEASON_NOT_FOUND') return t.dailyLogin.errors.seasonNotFound
    }

    return t.dailyLogin.claimError
  }

  async function handleClaim(day: number) {
    const reward = rewards.find((item) => item.day === day)
    if (!reward || reward.state !== 'available' || claimingDay !== null || !discordLinked) return

    setClaimingDay(day)
    setMessage('')

    try {
      const result = await claimDailyLoginReward(day)
      setStatus(result.status)
      setMessage(t.dailyLogin.claimSuccess.replace('{day}', String(day).padStart(2, '0')))
    } catch (error) {
      setMessage(getClaimErrorMessage(error))
    } finally {
      setClaimingDay(null)
    }
  }

  return (
    <AuthenticatedLayout hideHeader title={t.dailyLogin.title} subtitle={t.dailyLogin.layoutSubtitle}>
      <main className="daily-login-page">
        <section className="daily-login-hero">
          <div className="daily-login-hero-copy">
            <p className="daily-login-kicker">{t.dailyLogin.kicker}</p>
            <h1>{t.dailyLogin.title}</h1>
            <p>{t.dailyLogin.subtitle}</p>
            <strong>{seasonMonth}</strong>
            <span>{t.dailyLogin.notice}</span>
          </div>
          <div className="daily-login-hero-art">
            <img src={royalAssets.rewards.chest} alt="" />
          </div>
          <div className="daily-login-hero-clock" aria-hidden="true">
            <span className="daily-login-clock-ring">
              <span className="daily-login-clock-symbol">◷</span>
              <span className="daily-login-clock-mark daily-login-clock-mark--top" />
              <span className="daily-login-clock-mark daily-login-clock-mark--right" />
              <span className="daily-login-clock-mark daily-login-clock-mark--bottom" />
              <span className="daily-login-clock-mark daily-login-clock-mark--left" />
            </span>
          </div>
          <div className="daily-login-progress-card" aria-label={t.dailyLogin.progressLabel}>
            <span>{t.dailyLogin.progressLabel}</span>
            <strong>
              {unlockedCount} / {totalDays} {t.dailyLogin.daysLabel}
            </strong>
            <div className="daily-login-progress-track" aria-hidden="true">
              <span style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        </section>

        <div className="daily-login-message" aria-live="polite">
          {message || (loadError ? t.dailyLogin.loadError : '')}
        </div>

        {isLoading && <div className="daily-login-message">{t.dailyLogin.loading}</div>}

        {loadError && (
          <div className="daily-login-message">
            <button type="button" onClick={() => void loadDailyLogin()}>
              {t.dailyLogin.retry}
            </button>
          </div>
        )}

        {!isLoading && status && !discordLinked && (
          <section className="daily-login-discord-required" aria-labelledby="daily-login-discord-title">
            <div>
              <h2 id="daily-login-discord-title">{t.integrations.discord}</h2>
              <p>{t.dailyLogin.discordRequired}</p>
            </div>
            <button type="button" onClick={() => connectDiscord('daily-login')}>
              {t.dailyLogin.connectDiscord}
            </button>
          </section>
        )}

        {availableReward && (
          <section className="daily-login-featured" aria-labelledby="daily-featured-title">
            <div>
              <p className="daily-login-kicker">{t.dailyLogin.currentRewardKicker}</p>
              <h2 id="daily-featured-title">
                {t.dailyLogin.dayLabel} {String(availableReward.day).padStart(2, '0')}
              </h2>
              <strong>{availableReward.name}</strong>
              <span>{t.dailyLogin.quantity.replace('{qty}', availableReward.quantity.toLocaleString('pt-BR'))}</span>
              <button type="button" disabled={claimingDay !== null || !discordLinked} onClick={() => void handleClaim(availableReward.day)}>
                {claimingDay === availableReward.day ? t.dailyLogin.claiming : t.dailyLogin.claimFeatured}
              </button>
            </div>
            <img src={availableReward.iconUrl ?? royalAssets.rewards.item} alt="" />
          </section>
        )}

        <section className="daily-login-grid" aria-label={t.dailyLogin.gridLabel}>
          {rewards.map((reward) => (
            <DailyRewardCard
              claimLabel={t.dailyLogin.claim}
              claimingLabel={t.dailyLogin.claiming}
              dayLabel={t.dailyLogin.dayLabel}
              disabled={claimingDay !== null || !discordLinked}
              fallbackImage={royalAssets.rewards.item}
              key={reward.day}
              isClaiming={claimingDay === reward.day}
              name={reward.name}
              onClaim={(day) => void handleClaim(day)}
              quantityLabel={t.dailyLogin.quantity}
              reward={reward}
              stateLabel={getRewardStateLabel(reward.state, t.dailyLogin.states)}
            />
          ))}
        </section>

        <section className="daily-login-info" aria-labelledby="daily-info-title">
          <h2 id="daily-info-title">{t.dailyLogin.infoTitle}</h2>
          <ul>
            {t.dailyLogin.infoItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </main>
    </AuthenticatedLayout>
  )
}
