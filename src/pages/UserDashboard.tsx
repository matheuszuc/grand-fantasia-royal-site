import { useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import EmailVerificationCard from '../features/user-panel/components/EmailVerificationCard'
import { getUserPanelData } from '../features/user-panel/services/userPanelService'
import type { UserOrderSummary, UserPanelData } from '../features/user-panel/types/userPanelTypes'
import { BRAND } from '../config/brand'
import { royalAssets } from '../assets/royalAssets'
import { useAuth } from '../contexts/AuthContext'
import { supportDiscordUrl } from '../data/siteLinks'
import { ApiError, getApiErrorMessage } from '../services/api'

const SCALE_CAP = 30000

function formatDate(iso: string | null): string {
  if (!iso) return '-'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('pt-BR')
}

function orderTitle(order: UserOrderSummary): string {
  if (order.apAmount > 0) return `${order.apAmount.toLocaleString('pt-BR')} Moedas da Realeza`
  return order.packageName
}

export default function UserDashboard() {
  const { setUser, logout, user } = useAuth()
  const navigate = useNavigate()
  const [panelData, setPanelData] = useState<UserPanelData | null>(null)
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  useEffect(() => {
    let isMounted = true

    async function loadDashboard() {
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

    loadDashboard()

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

  async function handleLogout() {
    setIsLoggingOut(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error))
    } finally {
      setIsLoggingOut(false)
    }
  }

  const displayName = panelData?.user.name || user?.name || user?.email || 'Jogador'
  const initial = displayName.charAt(0).toUpperCase()
  const availableAp = panelData?.balances.availableAp ?? 0
  const accumulated = panelData?.balances.cycleAccumulatedAp ?? 0
  const scalePercent = Math.min(100, Math.round((accumulated / SCALE_CAP) * 100))
  const paidOrders = panelData?.balances.paidOrdersCount ?? 0
  const recentOrders = (panelData?.orders ?? []).slice(0, 5)

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? 'app-nav-item active' : 'app-nav-item'

  return (
    <div className="gfr">
      <div className="starfield" />
      <div className="app-shell">
        <aside className="app-sidebar">
          <div className="app-brand">
            <img className="app-brand-logo" src={BRAND.logo} alt={BRAND.name} />
            <span className="app-brand-word">Painel Royal</span>
          </div>

          <nav className="app-nav-group" aria-label="Menu do painel">
            <NavLink to="/painel" end className={navLinkClass}><span className="icon">⌂</span> Painel</NavLink>
            <NavLink to="/painel/recompensas" className={navLinkClass}><span className="icon">♛</span> Escala de Recompensas</NavLink>
            <NavLink to="/painel/conta" className={navLinkClass}><span className="icon">○</span> Conta</NavLink>
            <NavLink to="/painel/loja" className={navLinkClass}><span className="icon">◆</span> Comprar Moeda da Realeza</NavLink>
            <NavLink to="/hall-da-fama" className={navLinkClass}><span className="icon">⚑</span> Hall da Fama</NavLink>
            <a className="app-nav-item" href={supportDiscordUrl} target="_blank" rel="noopener noreferrer"><span className="icon">✦</span> Discord</a>
          </nav>

          <div className="app-sidebar-footer">
            <div className="app-user-chip">
              <div className="app-user-avatar"><img src={royalAssets.crystals.blue} alt="" /><span>{initial}</span></div>
              <div className="app-user-info">
                <div className="app-user-name">{displayName}</div>
                <div className="app-user-role">Membro do Reino</div>
              </div>
            </div>
            <button type="button" className="app-nav-item" onClick={handleLogout} disabled={isLoggingOut} style={{ marginTop: 8 }}>
              <span className="icon">⎋</span> {isLoggingOut ? 'Saindo...' : 'Sair'}
            </button>
          </div>
        </aside>

        <main className="app-main">
          <section className="app-header">
            <div>
              <p className="app-header-kicker">Salao do Jogador</p>
              <h1>Bem-vindo, {displayName}</h1>
              <p>Resumo real da sua conta, saldo, compras e progresso no ciclo atual.</p>
            </div>
            <img className="app-header-crystal" src={royalAssets.crystals.gold} alt="" />
          </section>

          {isLoading && <div className="dash-card" role="status">Carregando o painel...</div>}

          {!isLoading && errorMessage && (
            <div className="dash-card" role="alert" style={{ borderColor: 'var(--gfr-color-danger-500)' }}>{errorMessage}</div>
          )}

          {!isLoading && panelData && (
            <>
              <div className="dash-grid">
                <div className="dash-card">
                  <img className="dash-card-art" src={royalAssets.rewards.coins} alt="" />
                  <div className="dash-label">Moeda da Realeza</div>
                  <div className="dash-value">{availableAp.toLocaleString('pt-BR')}</div>
                  <div className="dash-hint">Saldo disponivel</div>
                </div>
                <div className="dash-card">
                  <img className="dash-card-art" src={royalAssets.crystals.blue} alt="" />
                  <div className="dash-label">Progresso da Escala</div>
                  <div className="dash-value">{scalePercent}%</div>
                  <div className="dash-hint">
                    {accumulated.toLocaleString('pt-BR')} / {SCALE_CAP.toLocaleString('pt-BR')} pontos
                    {panelData.balances.currentCycleNumber ? ` · ciclo ${panelData.balances.currentCycleNumber}` : ''}
                  </div>
                </div>
                <div className="dash-card">
                  <img className="dash-card-art" src={royalAssets.rewards.chest} alt="" />
                  <div className="dash-label">Compras</div>
                  <div className="dash-value">{paidOrders}</div>
                  <div className="dash-hint">Pedidos pagos</div>
                </div>
              </div>

              {!panelData.user.emailVerified && <div style={{ marginBottom: 12 }}><EmailVerificationCard user={panelData.user} /></div>}

              <section className="dashboard-quest-board" aria-labelledby="dashboard-quest-title">
                <div>
                  <p className="app-header-kicker">Escala de Recompensas</p>
                  <h2 id="dashboard-quest-title">Proxima rota de progressao</h2>
                  <p>{accumulated.toLocaleString('pt-BR')} pontos acumulados no ciclo atual. O resgate continua na rota protegida da escala.</p>
                </div>
                <NavLink className="royal-home-cta royal-home-cta--primary" to="/painel/recompensas">Ver escala</NavLink>
              </section>

              <div className="dash-section-title">Ultimas Compras</div>
              {recentOrders.length === 0 ? (
                <div className="dash-card dash-empty-state">
                  <img src={royalAssets.rewards.chest} alt="" />
                  <div>
                    <strong>Nenhuma compra registrada</strong>
                    <div className="dash-hint">Quando houver pedidos reais no backend, eles aparecerao aqui.</div>
                  </div>
                </div>
              ) : (
                recentOrders.map((order) => (
                  <div className="char-row" key={order.id}>
                    <div className="char-avatar square"><img src={royalAssets.rewards.coins} alt="" /></div>
                    <div className="char-info">
                      <h4>{orderTitle(order)}</h4>
                      <p>{order.packageName} · {formatDate(order.paidAt ?? order.createdAt)}</p>
                    </div>
                    <div className="char-level gold">{order.formattedPrice}</div>
                  </div>
                ))
              )}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
