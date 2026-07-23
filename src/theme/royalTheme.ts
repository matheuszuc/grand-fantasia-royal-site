import { royalTokens } from './tokens'
export const royalTheme = {
  name: 'GF Royal',
  tokens: royalTokens,
  brand: { name: 'GF Royal', shortName: 'GFR', tagline: 'Uma jornada real de fantasia MMORPG.' },
} as const
export type RoyalTheme = typeof royalTheme
