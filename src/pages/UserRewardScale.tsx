import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useLocation } from 'react-router-dom'
import { ContextBackLink } from '../components/navigation'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import { getRewardTierRankNumber, type RewardTier, type RewardTierStatus } from '../data/rewardTiers'
import { useAuth } from '../contexts/AuthContext'
import {
  claimRewardTier,
  getPublicRewardTiers,
  getRewardScale,
  type RewardScale,
} from '../features/rewards/services/rewardsApi'
import RewardTierDetailsModal from '../features/user-panel/components/RewardTierDetailsModal'
import { useTranslation, type Translations } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import styles from './UserRewardScale.module.css'

type RewardCopy = Translations['rewards']

function formatMonthYear(locale: string) {
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
    .format(new Date())
    .replace(/^\w/, (letter) => letter.toUpperCase())
}

function getLocale(lang: string) {
  if (lang === 'en-US') return 'en-US'
  if (lang === 'es') return 'es-ES'
  if (lang === 'fr') return 'fr-FR'
  return 'pt-BR'
}

function interpolate(template: string, values: Record<string, string>) {
  return Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, value), template)
}

function getTierStatusCopy(status: RewardTierStatus, copy: RewardCopy) {
  if (status === 'claimed' || status === 'delivered') return copy.statusClaimed
  if (status === 'delivery_pending') return copy.statusDeliveryPending
  if (status === 'eligible') return copy.statusEligible
  return copy.statusLocked
}

function getTierState(status: RewardTierStatus) {
  if (status === 'claimed' || status === 'delivered') return 'claimed'
  if (status === 'delivery_pending') return 'pending'
  if (status === 'eligible') return 'eligible'
  return 'locked'
}

function getSealContent(tier: RewardTier) {
  if (tier.status === 'claimed' || tier.status === 'delivered') return '\u2713'
  if (tier.status === 'delivery_pending') return '\u23f3'
  return getRewardTierRankNumber(tier)
}

type ProgressRingProps = {
  percent: number
}

type ProgressRingStyle = CSSProperties & {
  '--progress-percent': string
}

function ProgressRing({ percent }: ProgressRingProps) {
  return (
    <div
      className={styles.progressRing}
      style={{ '--progress-percent': `${percent}%` } as ProgressRingStyle}
      aria-label={`${percent}%`}
    >
      <span>{percent}%</span>
    </div>
  )
}

type RankCardProps = {
  copy: RewardCopy
  currentAp: number
  formatAmount: (amount: number) => string
  isClaiming: boolean
  isPublicView?: boolean
  onClaim: (tier: RewardTier) => void
  onOpen: (tier: RewardTier) => void
  tier: RewardTier
}

function RankCard({
  copy,
  currentAp,
  formatAmount,
  isClaiming,
  isPublicView = false,
  onClaim,
  onOpen,
  tier,
}: RankCardProps) {
  const rankNumber = getRewardTierRankNumber(tier)
  const progress = Math.min(100, Math.round((currentAp / Math.max(tier.requiredUpTotal, 1)) * 100))
  const state = isPublicView ? 'public' : getTierState(tier.status)
  const canClaim = !isPublicView && tier.status === 'eligible'
  const rankLabel = interpolate(copy.rankLabel, { rank: String(rankNumber) })
  const requiredLabel = interpolate(copy.requiredPoints, { amount: formatAmount(tier.requiredUpTotal) })

  return (
    <article className={`${styles.rankCard} ${styles[`rankCard_${state}`]}`}>
      <div className={`${styles.rankSeal} ${styles[`rankSeal_${state}`]}`} aria-hidden="true">
        {isPublicView ? rankNumber : getSealContent(tier)}
      </div>

      <div className={styles.rankInfo}>
        <h3>{rankLabel}</h3>
        <p>{requiredLabel}</p>
        <button className={styles.itemsLink} onClick={() => onOpen(tier)} type="button">
          {copy.viewBoxItems}
        </button>
      </div>

      {!isPublicView && (
        <div className={styles.rankProgress} aria-label={`${progress}% ${rankLabel}`}>
          <span style={{ width: `${progress}%` }} />
        </div>
      )}

      {!isPublicView && (
        <div className={styles.rankAction}>
          {canClaim ? (
            <button className={styles.claimButton} disabled={isClaiming} onClick={() => onClaim(tier)} type="button">
              {isClaiming ? copy.claimingShort : copy.claim}
            </button>
          ) : (
            <span className={`${styles.rankBadge} ${styles[`rankBadge_${state}`]}`}>
              {getTierStatusCopy(tier.status, copy)}
            </span>
          )}
        </div>
      )}
    </article>
  )
}

export default function UserRewardScale() {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth()
  const location = useLocation()
  const { formatAmount, lang, t } = useTranslation()
  const [claimingTierCode, setClaimingTierCode] = useState<string>()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)
  const [publicTiers, setPublicTiers] = useState<RewardTier[]>([])
  const [scale, setScale] = useState<RewardScale>()
  const [selectedTierCode, setSelectedTierCode] = useState<string>()
  const [successMessage, setSuccessMessage] = useState<string>()
  const isPanelRoute = location.pathname.startsWith('/painel') || location.pathname.startsWith('/dashboard')
  const isVisitorView = !isAuthLoading && !isAuthenticated
  const visibleTiers = isVisitorView ? publicTiers : scale?.tiers
  const selectedTier = useMemo(
    () => visibleTiers?.find((tier) => tier.code === selectedTierCode) ?? null,
    [selectedTierCode, visibleTiers],
  )
  const currentAp = scale?.currentCycle.accumulatedAp ?? 0
  const maxAp = scale?.tiers.at(-1)?.requiredUpTotal ?? publicTiers.at(-1)?.requiredUpTotal ?? 1
  const missingAp = scale?.nextRank?.missingAp ?? 0
  const cyclePercent = Math.min(100, Math.round((currentAp / Math.max(maxAp, 1)) * 100))
  const locale = getLocale(lang)

  async function loadScale() {
    setErrorMessage(undefined)
    setIsLoading(true)

    try {
      if (isVisitorView) {
        const nextTiers = await getPublicRewardTiers()
        setPublicTiers(nextTiers)
        setScale(undefined)
      } else if (isAuthenticated) {
        const nextScale = await getRewardScale()
        setScale(nextScale)
        setPublicTiers([])
      }
    } catch {
      setErrorMessage(t.rewards.loadError)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (!isAuthLoading) {
      void loadScale()
    }
  }, [isAuthLoading, isAuthenticated])

  useEffect(() => {
    function refreshScaleAfterPayment() {
      if (isAuthenticated) {
        void loadScale()
      }
    }

    window.addEventListener('grand-fantasia-royal:payment-updated', refreshScaleAfterPayment)

    return () => {
      window.removeEventListener('grand-fantasia-royal:payment-updated', refreshScaleAfterPayment)
    }
  }, [isAuthenticated])

  async function handleClaim(tier: RewardTier) {
    if (!isAuthenticated) return

    setErrorMessage(undefined)
    setSuccessMessage(undefined)
    setClaimingTierCode(tier.code)

    try {
      await claimRewardTier(tier.code)
      await loadScale()
      setSuccessMessage(t.rewards.claimSuccess)
    } catch {
      setErrorMessage(t.rewards.claimError)
    } finally {
      setClaimingTierCode(undefined)
    }
  }

  const content = (
    <main className={styles.page}>
      {!isPanelRoute && (
        <section className={styles.publicHeader}>
          <ContextBackLink />
          <p>{t.rewards.scaleKicker}</p>
          <h1>{t.rewards.scaleTitle}</h1>
          <span>{t.rewards.publicSubtitle}</span>
        </section>
      )}

      {isVisitorView && (
        <section className={styles.loginNotice}>
          {t.rewards.loginNotice}
        </section>
      )}

      {errorMessage && (
        <div className={styles.alertWrap}>
          <Alert tone="error">{errorMessage}</Alert>
        </div>
      )}

      {successMessage && (
        <div className={styles.alertWrap}>
          <Alert tone="success">{successMessage}</Alert>
        </div>
      )}

      {isAuthLoading || isLoading ? (
        <section className={styles.state} role="status">
          {t.rewards.loading}
        </section>
      ) : visibleTiers ? (
        <>
          {!isVisitorView && scale && (
            <section className={styles.progressCard} aria-labelledby="reward-progress-title">
              <ProgressRing percent={cyclePercent} />

              <div className={styles.progressCopy}>
                <h2 id="reward-progress-title">
                  {t.panel.dashboard.cycleCurrent} {scale.currentCycle.cycleNumber} — {formatMonthYear(locale)}
                </h2>
                <p>
                  {interpolate(t.rewards.pointsAccumulated, {
                    current: formatAmount(currentAp),
                    max: formatAmount(maxAp),
                  })}
                </p>
                <p>
                  {interpolate(t.rewards.missingNextRank, { amount: formatAmount(missingAp) })}
                </p>
              </div>
            </section>
          )}

          <section className={styles.rankList} aria-label={t.rewards.scaleGridLabel}>
            {visibleTiers.map((tier) => (
              <RankCard
                copy={t.rewards}
                currentAp={currentAp}
                formatAmount={formatAmount}
                isClaiming={claimingTierCode === tier.code}
                isPublicView={isVisitorView}
                key={tier.code}
                onClaim={handleClaim}
                onOpen={(nextTier) => setSelectedTierCode(nextTier.code)}
                tier={tier}
              />
            ))}
          </section>
        </>
      ) : (
        <section className={styles.state}>{t.rewards.noScaleData}</section>
      )}

      {!isLoading && errorMessage && (
        <Button className={styles.retryButton} onClick={loadScale} variant="secondary">
          {t.rewards.retryButton}
        </Button>
      )}

      {selectedTier && (
        <RewardTierDetailsModal
          currentUp={currentAp}
          isClaiming={claimingTierCode === selectedTier.code}
          onClaim={handleClaim}
          onClose={() => setSelectedTierCode(undefined)}
          tier={selectedTier}
        />
      )}
    </main>
  )

  if (isPanelRoute) {
    return (
      <AuthenticatedLayout title={t.rewards.scaleTitle} subtitle={t.rewards.publicSubtitle}>
        {content}
      </AuthenticatedLayout>
    )
  }

  return content
}
