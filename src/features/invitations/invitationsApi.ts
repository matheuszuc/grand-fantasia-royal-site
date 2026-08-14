import { apiRequest } from '../../services/api'

export type InvitationLink = { code: string; invitationUrl: string }

export function getOrCreateInvitationLink() {
  return apiRequest<InvitationLink>('/api/invitations/code', { method: 'POST', csrf: true })
}
