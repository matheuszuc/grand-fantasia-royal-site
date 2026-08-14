import { apiRequest } from '../../services/api'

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

type DiscordConnectionMessages = {
  connectedSuccess: string
  connectError: string
  discordAlreadyLinked: string
}

export function getDiscordConnectionResultMessage(
  result: string,
  messages: DiscordConnectionMessages,
) {
  if (result === 'connected') return messages.connectedSuccess
  if (result === 'DISCORD_ALREADY_LINKED') return messages.discordAlreadyLinked
  return messages.connectError
}

export async function connectDiscord(returnTo: DiscordReturnTarget = 'integrations') {
  const query = new URLSearchParams({ returnTo })
  const response = await apiRequest<{ authorizationUrl: string }>(
    `/api/integrations/discord/connect?${query.toString()}`,
    {
      csrf: true,
      method: 'POST',
    },
  )
  window.location.assign(response.authorizationUrl)
}

export function getRegistrationDiscordStatus() {
  return apiRequest<{ email: string; linked: boolean }>('/api/integrations/discord/register/status')
}

export async function connectRegistrationDiscord() {
  const response = await apiRequest<{ authorizationUrl: string }>(
    '/api/integrations/discord/register/connect',
    { method: 'POST' },
  )
  window.location.assign(response.authorizationUrl)
}

export function completeRegistrationDiscord() {
  return apiRequest<{ success: true }>('/api/integrations/discord/register/complete', {
    method: 'POST',
  })
}
