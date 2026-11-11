import { ACTIVE_SEASON, CHRISTMAS_LOGO } from './season'

// Na temporada de Natal o logo do menu, do rodape e da gestao vira a versao natalina.
const isChristmas = ACTIVE_SEASON === 'christmas'

export const BRAND = {
  name: 'GF Royal',
  logo: isChristmas ? CHRISTMAS_LOGO.small : '/assets/branding/gf-royal-mark-cap70.webp',
  heroLogo: '/assets/branding/gf-royal-logo-cap70.webp',
  discord: import.meta.env.VITE_DISCORD_URL || 'https://discord.gg/jnY8XxVmu3',
} as const
