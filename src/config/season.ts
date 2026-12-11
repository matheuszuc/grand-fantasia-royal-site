export type Season = 'christmas' | 'new-year'

// Midnight on December 26 in São Paulo, independent of the visitor's time zone.
export const NEW_YEAR_START = Date.parse('2026-12-26T00:00:00-03:00')

export function seasonAt(now = Date.now()): Season {
  return now >= NEW_YEAR_START ? 'new-year' : 'christmas'
}

// Logo natalino (fundo transparente) em public/assets/christmas.
// O logo aparece com no maximo ~260px, entao 480px cobre telas de alta densidade.
export const CHRISTMAS_LOGO = {
  src: '/assets/christmas/natal-brand-logo-480.webp',
  width: 480,
  height: 333,
}

const DAY_MS = 24 * 60 * 60 * 1000

// Dias inteiros ate o 25/dez (0 no proprio dia). So conta em novembro e
// dezembro; no resto do ano retorna null e a interface mostra "Boas festas".
export function daysUntilChristmas(date: Date = new Date()): number | null {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const christmas = new Date(date.getFullYear(), 11, 25)
  if (date.getMonth() < 10 || today > christmas) return null
  return Math.round((christmas.getTime() - today.getTime()) / DAY_MS)
}
