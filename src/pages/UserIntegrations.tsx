import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { RoyalIcon } from '../components/icons/RoyalIcon'
import {
  connectDiscord,
  disconnectDiscord,
  getDiscordConnectionResultMessage,
  getDiscordIntegrationStatus,
  type DiscordIntegrationStatus,
} from '../features/integrations/discordIntegrationApi'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { getApiErrorMessage } from '../services/api'
import styles from './UserIntegrations.module.css'

export default function UserIntegrations() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [status, setStatus] = useState<DiscordIntegrationStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isDisconnecting, setIsDisconnecting] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const result = searchParams.get('discord')

    if (result) {
      setMessage(getDiscordConnectionResultMessage(result, t.integrations))
      navigate('/painel/integracoes', { replace: true })
    }

    getDiscordIntegrationStatus()
      .then(setStatus)
      .catch((error) => setMessage(getApiErrorMessage(error)))
      .finally(() => setIsLoading(false))
  }, [navigate, searchParams, t])

  async function handleDisconnect() {
    if (!window.confirm(t.integrations.disconnectConfirm)) return

    setIsDisconnecting(true)
    setMessage('')

    try {
      setStatus(await disconnectDiscord())
      setMessage(t.integrations.disconnectedSuccess)
    } catch (error) {
      setMessage(getApiErrorMessage(error))
    } finally {
      setIsDisconnecting(false)
    }
  }

  const account = status?.account

  return (
    <AuthenticatedLayout title={t.integrations.title} subtitle={t.integrations.subtitle}>
      <main className={styles.page}>
        <div className={styles.intro}>
          <p>{t.integrations.description}</p>
        </div>

        <div className={styles.message} aria-live="polite">
          {message || (isLoading ? t.integrations.loading : '')}
        </div>

        {!isLoading && status && (
          <article className={styles.card}>
            <header className={styles.cardHeader}>
              <span className={styles.logo} aria-hidden="true"><RoyalIcon name="discord" /></span>
              <h2>{t.integrations.discord}</h2>
            </header>

            <div className={styles.status}>
              <span
                className={`${styles.statusDot} ${status.linked ? styles.statusDotConnected : ''}`}
                aria-hidden="true"
              />
              <span>{t.integrations.status}: {status.linked ? t.integrations.connected : t.integrations.notConnected}</span>
            </div>

            {account ? (
              <div className={styles.account}>
                {account.avatarUrl ? (
                  <img className={styles.avatar} src={account.avatarUrl} alt="" />
                ) : (
                  <span className={styles.avatarFallback} aria-hidden="true"><RoyalIcon name="user" /></span>
                )}
                <div className={styles.accountCopy}>
                  <strong>{account.displayName ?? account.username}</strong>
                  <span>@{account.username}</span>
                </div>
              </div>
            ) : (
              <p>{t.integrations.unlockDailyLogin}</p>
            )}

            <div className={styles.actions}>
              <button className={styles.button} type="button" onClick={() => connectDiscord('integrations')}>
                <RoyalIcon name="discord" />
                {status.linked ? t.integrations.reconnect : t.integrations.connect}
              </button>
              {status.linked && (
                <button
                  className={styles.secondaryButton}
                  type="button"
                  disabled={isDisconnecting}
                  onClick={() => void handleDisconnect()}
                >
                  {isDisconnecting ? t.integrations.disconnecting : t.integrations.disconnect}
                </button>
              )}
            </div>
          </article>
        )}
      </main>
    </AuthenticatedLayout>
  )
}
