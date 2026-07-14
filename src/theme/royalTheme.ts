import { royalTokens } from './tokens'
export const royalTheme = {
  name: 'Grand Fantasia Royal',
  tokens: royalTokens,
  brand: { name: 'Grand Fantasia Royal', shortName: 'GFR', tagline: 'Uma jornada real de fantasia MMORPG.' },
} as const
export type RoyalTheme = typeof royalTheme
