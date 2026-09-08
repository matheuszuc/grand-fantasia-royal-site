import { WikiPublicProvider } from './contexts/WikiPublicContext'
import AppRoutes from './routes/AppRoutes'
import { AuthProvider } from './contexts/AuthContext'
import { RewardScaleProvider } from './contexts/RewardScaleContext'
import { I18nProvider } from './i18n'

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <RewardScaleProvider>
          <WikiPublicProvider><AppRoutes /></WikiPublicProvider>
        </RewardScaleProvider>
      </AuthProvider>
    </I18nProvider>
  )
}
