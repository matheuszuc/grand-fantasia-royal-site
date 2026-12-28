import { useWikiPublic } from '../contexts/WikiPublicContext'
import { celebrateReward } from '../components/seasonal/celebrateReward'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { royalAssets } from '../assets/royalAssets'
import { ContextBackLink } from '../components/navigation'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import {
  getRewardTierRankNumber,
  type RewardItem,
  type RewardOption,
  type RewardTier,
  type RewardTierStatus,
} from '../data/rewardTiers'
import { useAuth } from '../contexts/AuthContext'
import {
  claimRewardTier,
  getPublicRewardTiers,
  getRewardScale,
  type RewardScale,
} from '../features/rewards/services/rewardsApi'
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

function getScaleLabel(copy: RewardCopy, rankNumber: string) {
  return interpolate(copy.scaleLabel, { rank: rankNumber })
}

function getOptionLabel(option: RewardOption, copy: RewardCopy) {
  if (option.optionKey === 'DEFAULT') return copy.defaultOption
  if (/^[a-z]$/i.test(option.optionKey)) return interpolate(copy.rewardOption, { option: option.optionKey.toUpperCase() })
  return option.label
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

function RewardItemPreview({ item }: { item: RewardItem }) {
  const { t } = useTranslation()
  const { isEnabled: wikiEnabled } = useWikiPublic()
  const displayName = t.rewards.items[item.name] ?? item.name
  const itemBody = (
    <>
      <img src={item.imageUrl ?? royalAssets.rewards.item} alt="" />
      <span>{`${displayName} (x${item.quantity})`}</span>
    </>
  )

  if (!wikiEnabled || item.isPlaceholder) {
    return <div className={styles.rewardItem}>{itemBody}</div>
  }

  return item.wikiUrl ? (
    <Link className={styles.rewardItem} to={item.wikiUrl}>
      {itemBody}
    </Link>
  ) : (
    <div className={`${styles.rewardItem} ${styles.rewardItemMissing}`}>
      {itemBody}
      <em>{t.rewards.itemNotFound}</em>
    </div>
  )
}

function isOptionSelected(tier: RewardTier, option: RewardOption) {
  return (
    tier.selectedRewardOptionId === option.id ||
    tier.selectedOptionKey === option.optionKey ||
    tier.selectedBoxItemId === option.boxItemId
  )
}

export default function UserRewardScale() {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth()
  const location = useLocation()
  const { formatAmount, lang, t } = useTranslation()
  const [claimingTierCode, setClaimingTierCode] = useState<string>()
  const [confirmingClaim, setConfirmingClaim] = useState<{ option: RewardOption; tier: RewardTier }>()
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)
  const [optionIndex, setOptionIndex] = useState(0)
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
    if (visibleTiers && visibleTiers.length > 0 && !visibleTiers.some((tier) => tier.code === selectedTierCode)) {
      setSelectedTierCode(visibleTiers[0]?.code)
    }
  }, [selectedTierCode, visibleTiers])

  useEffect(() => {
    if (!selectedTier) return
    const preselected = selectedTier.options.findIndex((option) => isOptionSelected(selectedTier, option))
    setOptionIndex(preselected >= 0 ? preselected : 0)
    // Reagir apenas a troca de rank (nao a cada atualizacao dos dados do mesmo tier,
    // ex: apos um resgate), para nao "pular" a opcao que o usuario esta navegando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTier?.code])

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

  async function submitClaim(tier: RewardTier, option: RewardOption) {
    if (!isAuthenticated) return

    setErrorMessage(undefined)
    setSuccessMessage(undefined)
    setClaimingTierCode(tier.code)

    try {
      await claimRewardTier(tier.code, option.id)
      await loadScale()
      celebrateReward()
      setSuccessMessage(t.rewards.claimSuccess)
      setConfirmingClaim(undefined)
    } catch {
      setErrorMessage(t.rewards.claimError)
    } finally {
      setClaimingTierCode(undefined)
    }
  }

  function handleClaim(tier: RewardTier, option: RewardOption) {
    if (tier.options.length > 1) {
      setConfirmingClaim({ tier, option })
      return
    }

    void submitClaim(tier, option)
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

          <nav className={styles.rankTabs} aria-label={t.rewards.scaleGridLabel}>
            {visibleTiers.map((tier) => {
              const rankNumber = getRewardTierRankNumber(tier)
              const state = isVisitorView ? 'public' : getTierState(tier.status)
              const boxIconUrl = tier.options.find((option) => option.boxIconUrl)?.boxIconUrl
              const showStatusBadge =
                !isVisitorView && (tier.status === 'claimed' || tier.status === 'delivered' || tier.status === 'delivery_pending')

              return (
                <button
                  className={`${styles.rankTab} ${styles[`rankTab_${state}`]} ${tier.code === selectedTier?.code ? styles.rankTabActive : ''}`}
                  key={tier.code}
                  aria-pressed={tier.code === selectedTier?.code}
                  data-rank={rankNumber}
                  style={{ '--chest': Math.max(1, Math.min(7, Number(rankNumber))) } as CSSProperties}
                  onClick={() => setSelectedTierCode(tier.code)}
                  type="button"
                >
                  <span className={styles.rankTabIconWrap}>
                    {boxIconUrl ? (
                      <img alt="" className={styles.rankTabIcon} src={boxIconUrl} />
                    ) : (
                      <span className={styles.rankTabIconFallback}>{rankNumber}</span>
                    )}
                    {showStatusBadge && <span className={styles.rankTabStatusBadge}>{getSealContent(tier)}</span>}
                  </span>
                  <strong>{interpolate(t.rewards.rankLabel, { rank: String(rankNumber) })}</strong>
                  <em>{isVisitorView ? t.rewards.viewRewards : getTierStatusCopy(tier.status, t.rewards)}</em>
                </button>
              )
            })}
          </nav>

          {selectedTier && (() => {
            const options = selectedTier.options
            const hasMultipleOptions = options.length > 1
            const currentOption = options[optionIndex] ?? options[0]
            const canClaim = !isVisitorView && selectedTier.status === 'eligible'
            const isClaimingTier = claimingTierCode === selectedTier.code

            return (
              <section className={styles.rankPanel} aria-labelledby="reward-rank-title">
                <div className={styles.rankPanelHeader}>
                  {(currentOption?.boxIconUrl ?? selectedTier.options.find((option) => option.boxIconUrl)?.boxIconUrl) && (
                    <img
                      alt=""
                      className={styles.rankPanelBox}
                      src={currentOption?.boxIconUrl ?? selectedTier.options.find((option) => option.boxIconUrl)?.boxIconUrl ?? ''}
                    />
                  )}
                  <p className={styles.rankPanelKicker}>
                    {getScaleLabel(t.rewards, String(getRewardTierRankNumber(selectedTier)))}
                  </p>
                  <h2 id="reward-rank-title">
                    {interpolate(t.rewards.rankLabel, { rank: String(getRewardTierRankNumber(selectedTier)) })}
                  </h2>
                  <span className={styles.rankPanelPoints}>
                    {interpolate(t.rewards.requiredPoints, { amount: formatAmount(selectedTier.requiredUpTotal) })}
                  </span>
                  {!isVisitorView && (
                    <span className={`${styles.rankBadge} ${styles[`rankBadge_${getTierState(selectedTier.status)}`]}`}>
                      {getTierStatusCopy(selectedTier.status, t.rewards)}
                    </span>
                  )}
                </div>

                {!isVisitorView && selectedTier.status === 'locked' && (
                  <div className={styles.lockedNotice}>
                    {interpolate(t.rewards.missingToUnlock, {
                      amount: formatAmount(Math.max(0, selectedTier.requiredUpTotal - currentAp)),
                    })}
                  </div>
                )}

                {currentOption && (
                  <div className={styles.rewardViewer}>
                    {hasMultipleOptions && (
                      <button
                        aria-label={t.rewards.previousOption}
                        className={styles.rewardNavArrow}
                        onClick={() => setOptionIndex((index) => (index - 1 + options.length) % options.length)}
                        type="button"
                      >
                        &#8249;
                      </button>
                    )}

                    <div className={styles.rewardViewerBody}>
                      <p className={styles.rewardViewerBoxName}>{currentOption.boxName}</p>
                      {hasMultipleOptions && (
                        <p className={styles.rewardViewerOptionLabel}>{getOptionLabel(currentOption, t.rewards)}</p>
                      )}
                      {isOptionSelected(selectedTier, currentOption) && (
                        <span className={styles.selectedBadge}>{t.rewards.selectedOption}</span>
                      )}

                      {currentOption.contents.length > 0 ? (
                        <div className={styles.rewardItemList}>
                          {currentOption.contents.map((item) => (
                            <RewardItemPreview
                              item={item}
                              key={`${currentOption.optionKey}-${item.itemId ?? item.name}-${item.quantity}`}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className={styles.rewardItemsPlaceholder}>
                          <p>{t.rewards.emptyBoxContents}</p>
                        </div>
                      )}
                    </div>

                    {hasMultipleOptions && (
                      <button
                        aria-label={t.rewards.nextOption}
                        className={styles.rewardNavArrow}
                        onClick={() => setOptionIndex((index) => (index + 1) % options.length)}
                        type="button"
                      >
                        &#8250;
                      </button>
                    )}
                  </div>
                )}

                {!isVisitorView && currentOption && (
                  <div className={styles.rewardClaimBar}>
                    <button
                      className={styles.claimButton}
                      disabled={!canClaim || isClaimingTier}
                      onClick={() => handleClaim(selectedTier, currentOption)}
                      type="button"
                    >
                      {isClaimingTier
                        ? t.rewards.claimingShort
                        : canClaim
                          ? hasMultipleOptions
                            ? `${t.rewards.claim} ${getOptionLabel(currentOption, t.rewards)}`
                            : t.rewards.claim
                          : getTierStatusCopy(selectedTier.status, t.rewards)}
                    </button>
                  </div>
                )}
              </section>
            )
          })()}
        </>
      ) : (
        <section className={styles.state}>{t.rewards.noScaleData}</section>
      )}

      {!isLoading && errorMessage && (
        <Button className={styles.retryButton} onClick={loadScale} variant="secondary">
          {t.rewards.retryButton}
        </Button>
      )}

      {confirmingClaim && (
        <div className={styles.confirmBackdrop} role="presentation">
          <section className={styles.confirmModal} aria-modal="true" role="dialog" aria-labelledby="reward-confirm-title">
            <h2 id="reward-confirm-title">{t.rewards.confirmReward}</h2>
            <div className={styles.confirmChoice}>
              <div>
                <p>{getOptionLabel(confirmingClaim.option, t.rewards)}</p>
                <strong>{getScaleLabel(t.rewards, String(getRewardTierRankNumber(confirmingClaim.tier)))}</strong>
              </div>
            </div>
            <div className={styles.confirmContents}>
              {confirmingClaim.option.contents.slice(0, 6).map((item) => (
                <RewardItemPreview item={item} key={`confirm-${item.itemId ?? item.name}-${item.quantity}`} />
              ))}
            </div>
            <p className={styles.confirmWarning}>
              <strong>{t.rewards.definitiveChoice}.</strong> {t.rewards.cannotChangeChoice}
            </p>
            <div className={styles.confirmActions}>
              <Button onClick={() => setConfirmingClaim(undefined)} variant="ghost">
                {t.rewards.cancel}
              </Button>
              <Button
                disabled={claimingTierCode === confirmingClaim.tier.code}
                onClick={() => void submitClaim(confirmingClaim.tier, confirmingClaim.option)}
                variant="primary"
              >
                {claimingTierCode === confirmingClaim.tier.code ? t.rewards.claimingShort : t.rewards.confirmChoice}
              </Button>
            </div>
          </section>
        </div>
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
