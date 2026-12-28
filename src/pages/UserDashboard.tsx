import { Fireworks } from '../components/seasonal/Fireworks'
import { useSeason } from '../components/seasonal/SeasonProvider'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RoyalIcon, type RoyalIconName } from '../components/icons'
import { ChristmasCountdown } from '../components/seasonal'
import { RoyalButton } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import AvatarPicker from '../features/profile/components/AvatarPicker'
import CharactersSection from '../features/profile/components/CharactersSection'
import PlayerAvatar from '../features/profile/components/PlayerAvatar'
import EmailVerificationCard from '../features/user-panel/components/EmailVerificationCard'
import { getUserPanelData } from '../features/user-panel/services/userPanelService'
import type { UserPanelData } from '../features/user-panel/types/userPanelTypes'
import { useTranslation, type Translations } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { ApiError, getApiErrorMessage } from '../services/api'
import styles from './UserDashboard.module.css'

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
      <div className={styles.skeletonHero} />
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
  progress,
  value,
}: {
  accent: 'gold' | 'crystal'
  helper: string
  label: string
  mono?: boolean
  progress?: number
  value: string
}) {
  return (
    <article className={`${styles.summaryCard} ${accent === 'crystal' ? styles.summaryCardCrystal : styles.summaryCardGold}`}>
      <p>{label}</p>
      <strong className={mono ? styles.monoValue : undefined}>{value}</strong>
      <span>{helper}</span>
      {progress !== undefined && <progress aria-label={label} value={progress} max={100} />}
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
  const season = useSeason()
  const { setUser, user } = useAuth()
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false)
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
      setUser((current) => ({
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        role: data.user.role,
        status: data.user.status,
        emailVerified: data.user.emailVerified,
        avatarKey: current?.avatarKey ?? null,
      }))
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
        setUser((current) => ({
          id: data.user.id,
          name: data.user.name,
          email: data.user.email,
          role: data.user.role,
          status: data.user.status,
          emailVerified: data.user.emailVerified,
          avatarKey: current?.avatarKey ?? null,
        }))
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
        setUser((current) => ({
          id: data.user.id,
          name: data.user.name,
          email: data.user.email,
          role: data.user.role,
          status: data.user.status,
          emailVerified: data.user.emailVerified,
          avatarKey: current?.avatarKey ?? null,
        }))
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
  // Meta = limite do ultimo rank visivel da Escala, vindo do backend (configuracao do banco).
  const scaleGoal = panelData?.balances.scaleGoalPoints ?? null
  const scalePercent = scaleGoal ? Math.min(100, Math.round((accumulated / scaleGoal) * 100)) : 0

  return (
    // O banner "Ola, <nome>" ja e o cabecalho da Visao geral; o do layout ficaria repetido.
    <AuthenticatedLayout hideHeader title={t.panel.dashboard.title} subtitle={t.panel.dashboard.subtitle}>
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
          <section className={styles.heroBanner} aria-labelledby="dashboard-hello">
            <Fireworks />
            <button className={styles.heroAvatar} onClick={() => setIsAvatarPickerOpen(true)} title="Trocar avatar" type="button">
              <PlayerAvatar avatarKey={user?.avatarKey} name={panelData.user.name} size="xl" />
              <span aria-hidden="true">✎</span>
            </button>
            <div>
              <p className={styles.kicker}>{t.panel.dashboard.title}</p>
              <h1 id="dashboard-hello">Olá, <span>{panelData.user.name}</span></h1>
              <p className={styles.heroHint}>{accountStatusHint(panelData, t.panel.dashboard)}</p>
              {season === 'christmas' && <ChristmasCountdown className={styles.heroCountdown} />}
            </div>
            {panelData.features.shopEnabled && <Link className={styles.heroCta} to="/painel/loja">{t.panel.nav.store}</Link>}
          </section>
          <AvatarPicker onClose={() => setIsAvatarPickerOpen(false)} open={isAvatarPickerOpen} />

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
              label={season === 'royal-2027' ? t.auth.email : t.panel.dashboard.verification}
              value={panelData.user.emailVerified ? t.panel.verified : t.panel.pending}
            />
            {panelData.features.rewardsEnabled && (
              <SummaryCard
                accent="gold"
                helper={scaleGoal
                  ? `${formatAmount(accumulated)} / ${formatAmount(scaleGoal)} ${t.panel.dashboard.points}`
                  : `${formatAmount(accumulated)} ${t.panel.dashboard.points}`}
                label={t.panel.dashboard.scale}
                progress={season === 'royal-2027' ? scalePercent : undefined}
                mono
                value={`${scalePercent}%`}
              />
            )}
          </section>

          <CharactersSection avatarKey={user?.avatarKey} />

          {panelData.features.rewardsEnabled && season !== 'royal-2027' && (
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
                description="Gere seu link opaco para convidar novos jogadores."
                icon="users"
                label="Convites"
                tone="gold"
                to="/painel/convites"
              />
            </div>
          </section>
        </main>
      )}
    </AuthenticatedLayout>
  )
}
