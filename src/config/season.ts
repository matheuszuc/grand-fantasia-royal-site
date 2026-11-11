export type Season = 'christmas'

type MonthDay = { month: number; day: number }

// Janela em que o tema de Natal liga sozinho (inclusive). Vai de 1/nov ate o
// Dia de Reis (6/jan), entao o site volta ao visual normal sem novo deploy.
export const CHRISTMAS_WINDOW: { start: MonthDay; end: MonthDay } = {
  start: { month: 11, day: 1 },
  end: { month: 1, day: 6 },
}

function toOrdinal({ month, day }: MonthDay) {
  return month * 100 + day
}

function isInsideWindow(date: Date, window: { start: MonthDay; end: MonthDay }) {
  const today = toOrdinal({ month: date.getMonth() + 1, day: date.getDate() })
  const start = toOrdinal(window.start)
  const end = toOrdinal(window.end)
  // Janela que atravessa a virada do ano (ex.: nov -> jan).
  return start <= end ? today >= start && today <= end : today >= start || today <= end
}

// VITE_SEASONAL_THEME controla o tema sazonal no build:
//   'christmas' -> sempre ligado | 'off' -> sempre desligado | vazio -> pela data.
export function resolveSeason(
  date: Date = new Date(),
  override: string | undefined = import.meta.env.VITE_SEASONAL_THEME,
): Season | null {
  const mode = override?.trim().toLowerCase()
  if (mode === 'off' || mode === 'none') return null
  if (mode === 'christmas') return 'christmas'
  return isInsideWindow(date, CHRISTMAS_WINDOW) ? 'christmas' : null
}

export const ACTIVE_SEASON = resolveSeason()

// Logo natalino (fundo transparente) em public/assets/christmas.
export const CHRISTMAS_LOGO = {
  large: '/assets/christmas/natal-brand-logo.webp',
  small: '/assets/christmas/natal-brand-logo-480.webp',
}

const DAY_MS = 24 * 60 * 60 * 1000

// Dias inteiros ate o proximo 25/dez (0 no proprio dia). Depois do Natal e ate
// o fim da janela retorna null, e a interface troca a contagem por "Boas festas".
export function daysUntilChristmas(date: Date = new Date()): number | null {
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const christmas = new Date(date.getFullYear(), 11, 25)
  // Em janeiro o Natal "deste ano" ja passou; nao conta para o proximo.
  if (date.getMonth() === 0 || today > christmas) return null
  return Math.round((christmas.getTime() - today.getTime()) / DAY_MS)
}
