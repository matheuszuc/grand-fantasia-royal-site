import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { RoyalIcon, type RoyalIconName } from '../components/icons'
import { RoyalButton } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import EmailVerificationCard from '../features/user-panel/components/EmailVerificationCard'
import { getUserPanelData } from '../features/user-panel/services/userPanelService'
import type { UserPanelData } from '../features/user-panel/types/userPanelTypes'
import { useTranslation, type Translations } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { ApiError, getApiErrorMessage } from '../services/api'
import styles from './UserDashboard.module.css'

const SCALE_CAP = 30000

type DashboardCopy = Translations['panel']['dashboard']

function accountStatusLabel(data: UserPanelData, copy: DashboardCopy) {
  if (data.user.accountStatus === 'active') return copy.accountActive
  if (data.user.accountStatus === 'pending_verification') return copy.accountPending
  return copy.accountRestricted
}

function accountStatusHint(data: UserPanelData, copy: DashboardCopy) {
  if (data.user.accountStatus === 'active') return copy.accountGood
  if (data.user.accountStatus === 'pending_verification') return copy.accountVerifyEmail
  return copy.accountLimited
}

function DashboardSkeleton({ label }: { label: string }) {
  return (
    <div className={styles.skeleton} role="status" aria-label={label}>
      <div className={styles.summaryGrid}>
        <div className={styles.skeletonCard} />
        <div className={styles.skeletonCard} />
        <div className={styles.skeletonCard} />
      </div>
      <div className={styles.skeletonWide} />
    </div>
  )
}

function SummaryCard({
  accent,
  helper,
  label,
  mono,
  value,
}: {
  accent: 'gold' | 'crystal'
  helper: string
  label: string
  mono?: boolean
  value: string
}) {
  return (
    <article className={`${styles.summaryCard} ${accent === 'crystal' ? styles.summaryCardCrystal : styles.summaryCardGold}`}>
      <p>{label}</p>
      <strong className={mono ? styles.monoValue : undefined}>{value}</strong>
      <span>{helper}</span>
    </article>
  )
}

function QuickAction({
  description,
  icon,
  label,
  symbol,
  tone,
  to,
}: {
  description: string
  icon?: RoyalIconName
  label: string
  symbol?: string
  tone: 'gold' | 'crystal'
  to: string
}) {
  return (
    <Link className={styles.quickAction} to={to}>
      <span className={`${styles.quickIcon} ${tone === 'gold' ? styles.quickIconGold : styles.quickIconCrystal}`} aria-hidden="true">
        {icon ? <RoyalIcon name={icon} /> : symbol}
      </span>
      <span className={styles.quickText}>
        <strong>{label}</strong>
        <span>{description}</span>
      </span>
      <span className={styles.quickArrow} aria-hidden="true">
        {'\u2192'}
      </span>
    </Link>
  )
}

export default function UserDashboard() {
  const { setUser } = useAuth()
  const { formatAmount, t } = useTranslation()
  const navigate = useNavigate()
  const [panelData, setPanelData] = useState<UserPanelData | null>(null)
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)

  async function loadDashboard() {
    setIsLoading(true)
    setErrorMessage(undefined)

    try {
      const data = await getUserPanelData()

      setPanelData(data)
      setUser({
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        role: data.user.role,
        status: data.user.status,
        emailVerified: data.user.emailVerified,
      })
    } catch (error) {
      setPanelData(null)

      if (error instanceof ApiError && error.status === 401) {
        setUser(null)
        navigate('/login', { replace: true })
        return
      }

      setErrorMessage(getApiErrorMessage(error))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    let isMounted = true

    async function loadMountedDashboard() {
      setIsLoading(true)
      setErrorMessage(undefined)

      try {
        const data = await getUserPanelData()

        if (!isMounted) return

        setPanelData(data)
        setUser({
          id: data.user.id,
          name: data.user.name,
          email: data.user.email,
          role: data.user.role,
          status: data.user.status,
          emailVerified: data.user.emailVerified,
        })
      } catch (error) {
        if (!isMounted) return

        setPanelData(null)

        if (error instanceof ApiError && error.status === 401) {
          setUser(null)
          navigate('/login', { replace: true })
          return
        }

        setErrorMessage(getApiErrorMessage(error))
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    loadMountedDashboard()

    return () => {
      isMounted = false
    }
  }, [navigate, setUser])

  useEffect(() => {
    let isMounted = true

    async function refreshDashboardAfterPayment() {
      try {
        const data = await getUserPanelData()

        if (!isMounted) return

        setPanelData(data)
        setUser({
          id: data.user.id,
          name: data.user.name,
          email: data.user.email,
          role: data.user.role,
          status: data.user.status,
          emailVerified: data.user.emailVerified,
        })
      } catch {
        // O carregamento manual seguinte mostra qualquer erro persistente.
      }
    }

    window.addEventListener('grand-fantasia-royal:payment-updated', refreshDashboardAfterPayment)

    return () => {
      isMounted = false
      window.removeEventListener('grand-fantasia-royal:payment-updated', refreshDashboardAfterPayment)
    }
  }, [setUser])

  const accumulated = panelData?.balances.cycleAccumulatedAp ?? 0
  const scalePercent = Math.min(100, Math.round((accumulated / SCALE_CAP) * 100))

  return (
    <AuthenticatedLayout title={t.panel.dashboard.title} subtitle={t.panel.dashboard.subtitle}>
      {isLoading && <DashboardSkeleton label={t.panel.dashboard.loadingLabel} />}

      {!isLoading && errorMessage && (
        <main className={styles.page}>
          <section className={styles.errorState} role="alert">
            <p>{errorMessage}</p>
            <RoyalButton onClick={loadDashboard} type="button">
              {t.panel.dashboard.retry}
            </RoyalButton>
          </section>
        </main>
      )}

      {!isLoading && panelData && (
        <main className={styles.page}>
          <div className={styles.pageTools} aria-label={t.panel.dashboard.preferences}>
            <LanguageSwitcher className={styles.languageSwitcher} />
          </div>

          {!panelData.user.emailVerified && <EmailVerificationCard user={panelData.user} />}

          <section className={styles.summaryGrid} aria-label={t.panel.dashboard.account}>
            <SummaryCard
              accent="gold"
              helper={accountStatusHint(panelData, t.panel.dashboard)}
              label={t.panel.dashboard.account}
              value={accountStatusLabel(panelData, t.panel.dashboard)}
            />
            <SummaryCard
              accent="crystal"
              helper={panelData.user.email}
              label={t.panel.dashboard.verification}
              value={panelData.user.emailVerified ? t.panel.verified : t.panel.pending}
            />
            <SummaryCard
              accent="gold"
              helper={`${formatAmount(accumulated)} / ${formatAmount(SCALE_CAP)} ${t.panel.dashboard.points}`}
              label={t.panel.dashboard.scale}
              mono
              value={`${scalePercent}%`}
            />
          </section>

          {panelData.features.rewardsEnabled && (
            <section className={styles.scaleCard} aria-labelledby="scale-card-title">
              <p className={styles.kicker}>{t.rewards.scaleTitle}</p>
              <h3 id="scale-card-title">{t.panel.dashboard.cycleCurrent}</h3>
              <div className={styles.progressTrack} aria-hidden="true">
                <span style={{ width: `${scalePercent}%` }} />
              </div>
              <p className={styles.progressText}>
                {formatAmount(accumulated)} {t.panel.dashboard.points} · {scalePercent}%
              </p>
            </section>
          )}

          <section className={styles.bottomGrid}>
            <section className={styles.panelCard} aria-labelledby="characters-title">
              <p className={styles.kicker}>{t.panel.dashboard.characters}</p>
              <h3 id="characters-title">{t.panel.dashboard.yourCharacters}</h3>
              <div className={styles.emptyCharacters}>
                <span aria-hidden="true">{'\u25c7'}</span>
                <p>{t.panel.dashboard.noCharacters}</p>
              </div>
            </section>

            <section className={styles.panelCard} aria-labelledby="quick-title">
              <p className={styles.kicker}>{t.panel.dashboard.shortcuts}</p>
              <h3 id="quick-title">{t.panel.dashboard.quickAccess}</h3>
              <div className={styles.quickGrid}>
                {panelData.features.rewardsEnabled && (
                  <QuickAction
                    description={t.panel.dashboard.viewScaleDescription}
                    label={t.panel.dashboard.viewScale}
                    symbol="♛"
                    tone="gold"
                    to="/painel/recompensas"
                  />
                )}
                {panelData.features.shopEnabled && (
                  <QuickAction
                    description={t.panel.dashboard.storeDescription}
                    label={t.panel.nav.store}
                    symbol="◆"
                    tone="crystal"
                    to="/painel/loja"
                  />
                )}
                <QuickAction
                  description={t.panel.dashboard.dailyLoginDescription}
                  label={t.panel.nav.dailyLogin}
                  symbol="◷"
                  tone="gold"
                  to="/painel/login-diario"
                />
                <QuickAction
                  description={t.panel.dashboard.battlePassDescription}
                  icon="trophy"
                  label={t.panel.nav.battlePass}
                  tone="crystal"
                  to="/painel/passe-de-batalha"
                />
              </div>
            </section>
          </section>
        </main>
      )}
    </AuthenticatedLayout>
  )
}
