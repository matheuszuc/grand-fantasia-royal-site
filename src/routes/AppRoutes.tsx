import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Loading } from '../components/ui'
import Header from '../components/layout/Header'
import AdminRoute from './AdminRoute'
import ProtectedRoute from './ProtectedRoute'
import PublicOnlyRoute from './PublicOnlyRoute'
import WikiPublicRoute from './WikiPublicRoute'
import RewardScaleRoute from './RewardScaleRoute'

const AdminAuditLogs = lazy(() => import('../pages/AdminAuditLogs'))
const AdminDashboard = lazy(() => import('../pages/AdminDashboard'))
const AdminGameDeliveries = lazy(() => import('../pages/AdminGameDeliveries'))
const AdminOrders = lazy(() => import('../pages/AdminOrders'))
const AdminRankingChampions = lazy(() => import('../pages/AdminRankingChampions'))
const AdminUsers = lazy(() => import('../pages/AdminUsers'))
const AdminManualRewardPurchase = lazy(() => import('../pages/AdminManualRewardPurchase'))
const AdminAccountTransfer = lazy(() => import('../pages/AdminAccountTransfer'))
const ForgotPassword = lazy(() => import('../pages/ForgotPassword'))
const LandingPage = lazy(() => import('../pages/LandingPage'))
const Download = lazy(() => import('../pages/Download'))
const HallDaFama = lazy(() => import('../pages/HallDaFama'))
const Login = lazy(() => import('../pages/Login'))
const NotFound = lazy(() => import('../pages/NotFound'))
const PrivacyPolicy = lazy(() => import('../pages/PrivacyPolicy'))
const Register = lazy(() => import('../pages/Register'))
const RegisterDiscord = lazy(() => import('../pages/RegisterDiscord'))
const ResetPassword = lazy(() => import('../pages/ResetPassword'))
const TermsOfUse = lazy(() => import('../pages/TermsOfUse'))
const UserDailyLogin = lazy(() => import('../pages/UserDailyLogin'))
const UserIntegrations = lazy(() => import('../pages/UserIntegrations'))
const UserAlchemy = lazy(() => import('../pages/UserAlchemy'))
const UserInvitations = lazy(() => import('../pages/UserInvitations'))
const UserDashboard = lazy(() => import('../pages/UserDashboard'))
const UserRewardScale = lazy(() => import('../pages/UserRewardScale'))
const UserStore = lazy(() => import('../pages/UserStore'))
const UserCharges = lazy(() => import('../pages/UserCharges'))
const VerifyEmail = lazy(() => import('../pages/VerifyEmail'))
const WikiRoyal = lazy(() => import('../pages/WikiRoyal'))
const WikiRoyalItem = lazy(() => import('../pages/WikiRoyalItem'))

function RouteFallback() {
  return <div className="grid min-h-screen place-items-center bg-(--gfr-gradient-page) text-(--gfr-color-white-soft)"><Loading /></div>
}

export default function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Header />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/codex" element={<WikiPublicRoute><Navigate to="/wiki" replace /></WikiPublicRoute>} />
        <Route path="/wiki" element={<WikiPublicRoute><WikiRoyal /></WikiPublicRoute>} />
        <Route path="/wiki/:id" element={<WikiPublicRoute><WikiRoyalItem /></WikiPublicRoute>} />
        <Route path="/download" element={<Download />} />
        <Route path="/hall-da-fama" element={<HallDaFama />} />
        <Route path="/escala" element={<Navigate replace to="/painel/escala" />} />
        <Route path="/loja" element={<UserStore />} />
        <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />
        <Route path="/register" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />
        <Route path="/registro" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />
        <Route path="/register/discord" element={<PublicOnlyRoute><RegisterDiscord /></PublicOnlyRoute>} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/verificar-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<PublicOnlyRoute><ForgotPassword /></PublicOnlyRoute>} />
        <Route path="/recuperar-senha" element={<PublicOnlyRoute><ForgotPassword /></PublicOnlyRoute>} />
        <Route path="/reset-password" element={<PublicOnlyRoute><ResetPassword /></PublicOnlyRoute>} />
        <Route path="/redefinir-senha" element={<PublicOnlyRoute><ResetPassword /></PublicOnlyRoute>} />
        <Route path="/termos" element={<TermsOfUse />} />
        <Route path="/terms" element={<TermsOfUse />} />
        <Route path="/privacidade" element={<PrivacyPolicy />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
        <Route path="/gestao/recarga-manual" element={<AdminRoute><AdminManualRewardPurchase /></AdminRoute>} />
        <Route path="/gestao/trocar-email" element={<AdminRoute><AdminAccountTransfer /></AdminRoute>} />
        <Route path="/admin/users" element={<AdminRoute><AdminUsers /></AdminRoute>} />
        <Route path="/admin/orders" element={<AdminRoute><AdminOrders /></AdminRoute>} />
        <Route path="/admin/game-deliveries" element={<AdminRoute><AdminGameDeliveries /></AdminRoute>} />
        <Route path="/admin/audit-logs" element={<AdminRoute><AdminAuditLogs /></AdminRoute>} />
        <Route path="/admin/champions" element={<AdminRoute><AdminRankingChampions /></AdminRoute>} />
        <Route path="/painel" element={<ProtectedRoute><UserDashboard /></ProtectedRoute>} />
        <Route path="/painel/seguranca" element={<ProtectedRoute><Navigate to="/painel" replace /></ProtectedRoute>} />
        <Route path="/painel/login-diario" element={<ProtectedRoute><UserDailyLogin /></ProtectedRoute>} />
        <Route path="/painel/integracoes" element={<ProtectedRoute><UserIntegrations /></ProtectedRoute>} />
        <Route path="/painel/convites" element={<ProtectedRoute><UserInvitations /></ProtectedRoute>} />
        <Route path="/painel/alquimia" element={<ProtectedRoute><UserAlchemy /></ProtectedRoute>} />
        {/* Passe de Batalha saiu do site (agora so no jogo): links antigos voltam ao painel. */}
        <Route path="/painel/passe-de-batalha" element={<Navigate replace to="/painel" />} />
        <Route path="/painel/loja" element={<ProtectedRoute><UserStore /></ProtectedRoute>} />
        <Route path="/painel/cobrancas" element={<ProtectedRoute><UserCharges /></ProtectedRoute>} />
        <Route path="/painel/recompensas" element={<ProtectedRoute><RewardScaleRoute><UserRewardScale /></RewardScaleRoute></ProtectedRoute>} />
        <Route path="/painel/escala" element={<ProtectedRoute><RewardScaleRoute><UserRewardScale /></RewardScaleRoute></ProtectedRoute>} />
        <Route path="/dashboard" element={<ProtectedRoute><UserDashboard /></ProtectedRoute>} />
        <Route path="/dashboard/store" element={<ProtectedRoute><UserStore /></ProtectedRoute>} />
        <Route path="/dashboard/rewards" element={<ProtectedRoute><RewardScaleRoute><UserRewardScale /></RewardScaleRoute></ProtectedRoute>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  )
}
