import { apiRequest, getApiBaseUrl } from '../../services/api'

export type DiscordIntegrationStatus = {
  provider: 'discord'
  linked: boolean
  account: {
    id: string
    username: string | null
    globalName: string | null
    displayName: string | null
    avatarUrl: string | null
    linkedAt: string | null
  } | null
}

export function getDiscordIntegrationStatus() {
  return apiRequest<DiscordIntegrationStatus>('/api/integrations/discord/')
}

export function disconnectDiscord() {
  return apiRequest<DiscordIntegrationStatus>('/api/integrations/discord/disconnect', {
    csrf: true,
    method: 'DELETE',
  })
}

type DiscordReturnTarget = 'integrations' | 'daily-login' | 'battle-pass'

export function getDiscordConnectUrl(returnTo: DiscordReturnTarget = 'integrations') {
  const query = new URLSearchParams({ returnTo })
  return `${getApiBaseUrl()}/api/integrations/discord/connect?${query.toString()}`
}

export function connectDiscord(returnTo: DiscordReturnTarget = 'integrations') {
  window.location.assign(getDiscordConnectUrl(returnTo))
}
