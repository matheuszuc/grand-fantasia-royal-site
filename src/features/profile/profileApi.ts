import { apiRequest } from '../../services/api'

// Mesmas chaves aceitas pelo backend (backend/src/modules/profile/profile.avatars.ts).
export const PROFILE_AVATARS = [
  { key: 'cristal', label: 'Cristal' },
  { key: 'sombra', label: 'Sombra' },
  { key: 'rubi', label: 'Rubi' },
  { key: 'imperador', label: 'Imperador' },
  { key: 'royal', label: 'Royal' },
] as const

export type ProfileAvatarKey = (typeof PROFILE_AVATARS)[number]['key']

export function getAvatarUrl(key: string | null | undefined) {
  return PROFILE_AVATARS.some((avatar) => avatar.key === key) ? `/assets/cap70/avatars/${key}.webp` : null
}

export type ProfileCharacter = {
  id: number
  name: string
  level: number | null
  className: string | null
}

export type ProfileCharactersResponse = {
  linked: boolean
  available: boolean
  characters: ProfileCharacter[]
}

export function setProfileAvatar(avatarKey: ProfileAvatarKey | null) {
  return apiRequest<{ avatarKey: ProfileAvatarKey | null }>('/api/profile/avatar', {
    body: { avatarKey },
    csrf: true,
    method: 'PUT',
  })
}

export function getProfileCharacters(signal?: AbortSignal) {
  return apiRequest<ProfileCharactersResponse>('/api/profile/characters', { signal })
}
