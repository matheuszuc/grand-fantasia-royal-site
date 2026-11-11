export type Season = 'christmas'

// Tema atual do site. Fica ligado ate trocarmos por outro tema; nao depende de
// data nem de variavel de ambiente. null volta ao visual padrao (roxo real).
export const ACTIVE_SEASON: Season | null = 'christmas'

// Logo natalino (fundo transparente) em public/assets/christmas.
export const CHRISTMAS_LOGO = {
  large: '/assets/christmas/natal-brand-logo.webp',
  small: '/assets/christmas/natal-brand-logo-480.webp',
}
