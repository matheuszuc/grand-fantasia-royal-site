export type Season = 'christmas' | 'new-year' | 'royal-2027'

// Midnight on December 26 in São Paulo, independent of the visitor's time zone.
export const NEW_YEAR_START = Date.parse('2026-12-26T00:00:00-03:00')
// Midnight on January 1, 2027 in São Paulo (New Year's Day).
export const NEW_YEAR_2027_DAY = Date.parse('2027-01-01T00:00:00-03:00')
// Midnight on January 2, 2027 in São Paulo: automatic cutover to the new MMORPG layout.
export const ROYAL_2027_START = Date.parse('2027-01-02T00:00:00-03:00')

export function seasonAt(now = Date.now()): Season {
  if (now >= ROYAL_2027_START) return 'royal-2027'
  if (now >= NEW_YEAR_START) return 'new-year'
  return 'christmas'
}

export interface Royal2027CountdownState {
  days: number
  hours: number
  minutes: number
  seconds: number
  isNewYearDay: boolean
  remainingMs: number
}

export function getRoyal2027Countdown(now = Date.now()): Royal2027CountdownState {
  const remainingMs = Math.max(0, ROYAL_2027_START - now)
  const totalSeconds = Math.floor(remainingMs / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return {
    days,
    hours,
    minutes,
    seconds,
    isNewYearDay: now >= NEW_YEAR_2027_DAY && now < ROYAL_2027_START,
    remainingMs,
  }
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
