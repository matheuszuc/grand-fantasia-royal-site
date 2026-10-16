import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AuthAlert, AuthLayout } from '../components/auth'
import formStyles from '../components/auth/AuthForm.module.css'
import { RoyalIcon } from '../components/icons/RoyalIcon'
import { RoyalButton } from '../components/ui'
import {
  completeRegistrationDiscord,
  connectRegistrationDiscord,
  getDiscordConnectionResultMessage,
  getRegistrationDiscordStatus,
} from '../features/integrations/discordIntegrationApi'
import { useTranslation } from '../i18n'
import { getApiErrorMessage } from '../services/api'

export default function RegisterDiscord() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [linked, setLinked] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isConnecting, setIsConnecting] = useState(false)
  const [isCompleting, setIsCompleting] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const result = searchParams.get('discord')
    if (result) {
      setMessage(getDiscordConnectionResultMessage(result, t.integrations))
      navigate('/register/discord', { replace: true })
    }

    getRegistrationDiscordStatus()
      .then((status) => {
        setEmail(status.email)
        setLinked(status.linked)
      })
      .catch((error) => setMessage(getApiErrorMessage(error)))
      .finally(() => setIsLoading(false))
  }, [navigate, searchParams, t])

  async function handleConnect() {
    setIsConnecting(true)
    setMessage('')
    try {
      await connectRegistrationDiscord()
    } catch (error) {
      setMessage(getApiErrorMessage(error))
      setIsConnecting(false)
    }
  }

  async function handleContinue() {
    setIsCompleting(true)
    setMessage('')
    try {
      await completeRegistrationDiscord()
      navigate('/login', { replace: true, state: { email } })
    } catch (error) {
      setMessage(getApiErrorMessage(error))
      setIsCompleting(false)
    }
  }

  return (
    <AuthLayout
      art="register"
      eyebrow="Etapa 3 de 3"
      title="Conecte seu Discord, se quiser."
      subtitle="Você pode vincular agora ou continuar sem Discord."
    >
      <h1 className={formStyles.title}>Discord opcional no cadastro</h1>
      <p className={formStyles.description}>
        Use a conta Discord que ficará vinculada a este usuário. Um Discord só pode pertencer a uma conta do site.
      </p>

      {message && <AuthAlert tone={linked ? 'success' : 'error'}>{message}</AuthAlert>}

      <div className={formStyles.form}>
        <RoyalButton
          block
          disabled={isLoading || linked}
          isLoading={isConnecting || isLoading}
          loadingText={isLoading ? 'Validando cadastro...' : 'Abrindo Discord...'}
          onClick={() => void handleConnect()}
          type="button"
        >
          <RoyalIcon name="discord" />
          {linked ? 'Discord conectado' : 'Conectar Discord'}
        </RoyalButton>

        {!linked && !isLoading && email && (
          <AuthAlert tone="info">
            Sem vincular o Discord, você não poderá participar do Login Diário nem do Passe de Batalha (ideal para conta "mula").
          </AuthAlert>
        )}

        {!isLoading && email && (
          <RoyalButton
            block
            isLoading={isCompleting}
            loadingText="Continuando..."
            onClick={() => void handleContinue()}
            type="button"
          >
            {linked ? 'Continuar para verificar o e-mail' : 'Não conectar agora'}
          </RoyalButton>
        )}

        {!isLoading && !email && (
          <p className={formStyles.footer}>
            Esta etapa expirou. <Link to="/register">Reiniciar cadastro</Link>
          </p>
        )}
      </div>
    </AuthLayout>
  )
}
