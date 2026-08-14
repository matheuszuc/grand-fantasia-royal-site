import { useState } from 'react'
import { RoyalButton } from '../components/ui'
import { getOrCreateInvitationLink, type InvitationLink } from '../features/invitations/invitationsApi'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import { getApiErrorMessage } from '../services/api'
import styles from './UserDashboard.module.css'

export default function UserInvitations() {
  const [invitation, setInvitation] = useState<InvitationLink | null>(null)
  const [message, setMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  async function handleGenerate() {
    setIsLoading(true)
    setMessage('')
    try {
      setInvitation(await getOrCreateInvitationLink())
    } catch (error) {
      setMessage(getApiErrorMessage(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function handleCopy() {
    if (!invitation) return
    await navigator.clipboard.writeText(invitation.invitationUrl)
    setMessage('Link copiado.')
  }

  return (
    <AuthenticatedLayout title="Convites" subtitle="Compartilhe um código opaco e acompanhe a validação com a administração.">
      <main className={styles.page}>
        <section className={styles.panelCard}>
          <p className={styles.kicker}>Seu link exclusivo</p>
          <h3>Convide novos jogadores</h3>
          <p>O link não revela seu usuário e não entrega recompensas automaticamente.</p>
          {message && <p role="status">{message}</p>}
          {invitation && (
            <input aria-label="Link de convite" readOnly value={invitation.invitationUrl} />
          )}
          <div className="flex flex-wrap gap-3 pt-4">
            <RoyalButton isLoading={isLoading} onClick={() => void handleGenerate()} type="button">
              {invitation ? 'Consultar meu link' : 'Gerar meu link'}
            </RoyalButton>
            {invitation && <RoyalButton onClick={() => void handleCopy()} type="button" variant="ghost">Copiar link</RoyalButton>}
          </div>
        </section>
      </main>
    </AuthenticatedLayout>
  )
}
