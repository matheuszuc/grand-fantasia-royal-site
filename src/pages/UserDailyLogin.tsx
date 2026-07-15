import { useMemo, useState } from 'react'
import { royalAssets } from '../assets/royalAssets'
import DailyRewardCard from '../features/daily-login/components/DailyRewardCard'
import { createDailyLoginRewards } from '../features/daily-login/data/dailyLoginRewards'
import type { DailyReward, DailyRewardKind, DailyRewardState } from '../features/daily-login/types/dailyLoginTypes'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'

const DAILY_TOTAL = 30

const rewardImages: Record<DailyRewardKind, string> = {
  blueCrystal: royalAssets.crystals.blue,
  chest: royalAssets.rewards.chest,
  coins: royalAssets.rewards.coins,
  goldCrystal: royalAssets.crystals.gold,
  item: royalAssets.rewards.item,
  purpleCrystal: royalAssets.crystals.purple,
}

function getSeasonMonth() {
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(new Date())
}

function getRewardStateLabel(state: DailyRewardState, labels: Record<DailyRewardState, string>) {
  return labels[state]
}

export default function UserDailyLogin() {
  const { t } = useTranslation()
  // TODO: substituir estado mockado pela API do Login Diario.
  const [rewards, setRewards] = useState<DailyReward[]>(() => createDailyLoginRewards())
  const [message, setMessage] = useState('')
  const availableReward = rewards.find((reward) => reward.state === 'available')
  const claimedCount = rewards.filter((reward) => reward.state === 'claimed').length
  const unlockedCount = claimedCount + (availableReward ? 1 : 0)
  const progressPercent = Math.round((unlockedCount / DAILY_TOTAL) * 100)
  const seasonMonth = useMemo(getSeasonMonth, [])

  function getRewardName(reward: DailyReward) {
    return t.dailyLogin.rewards[reward.nameKey] ?? reward.nameKey
  }

  function handleClaim(day: number) {
    const reward = rewards.find((item) => item.day === day)
    if (!reward || reward.state !== 'available') return

    setRewards((current) =>
      current.map((item) => (item.day === day ? { ...item, state: 'claimed' } : item)),
    )
    setMessage(t.dailyLogin.claimSuccess.replace('{day}', String(day).padStart(2, '0')))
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
              {unlockedCount} / {DAILY_TOTAL} {t.dailyLogin.daysLabel}
            </strong>
            <div className="daily-login-progress-track" aria-hidden="true">
              <span style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        </section>

        <div className="daily-login-message" aria-live="polite">
          {message}
        </div>

        {availableReward && (
          <section className="daily-login-featured" aria-labelledby="daily-featured-title">
            <div>
              <p className="daily-login-kicker">{t.dailyLogin.currentRewardKicker}</p>
              <h2 id="daily-featured-title">
                {t.dailyLogin.dayLabel} {String(availableReward.day).padStart(2, '0')}
              </h2>
              <strong>{getRewardName(availableReward)}</strong>
              <span>x{availableReward.quantity.toLocaleString('pt-BR')}</span>
              <button type="button" onClick={() => handleClaim(availableReward.day)}>
                {t.dailyLogin.claimFeatured}
              </button>
            </div>
            <img src={rewardImages[availableReward.kind]} alt="" />
          </section>
        )}

        <section className="daily-login-grid" aria-label={t.dailyLogin.gridLabel}>
          {rewards.map((reward) => (
            <DailyRewardCard
              claimLabel={t.dailyLogin.claim}
              dayLabel={t.dailyLogin.dayLabel}
              image={rewardImages[reward.kind]}
              key={reward.day}
              name={getRewardName(reward)}
              onClaim={handleClaim}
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
