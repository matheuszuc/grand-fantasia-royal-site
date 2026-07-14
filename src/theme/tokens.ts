export const royalTokens = {
  color: {
    ink: '#050A13', navy900: '#07111F', navy800: '#0B1B33', navy700: '#102744',
    royal700: '#164E8A', royal500: '#1677C8', crystal500: '#35B9FF', crystal300: '#8DDBFF',
    gold500: '#D7A84A', gold400: '#E8C56E', bronze500: '#8A5A2B', silver300: '#C9D3DF',
    whiteSoft: '#F4F7FB', textMuted: '#AAB6C5', success500: '#37B679', warning500: '#E3A93B',
    danger500: '#D94A4A', info500: '#4AA8E8',
  },
  font: {
    display: 'Cinzel, Georgia, serif', body: 'Inter, Manrope, Arial, sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  spacing: { 0: '0', 1: '0.25rem', 2: '0.5rem', 3: '0.75rem', 4: '1rem', 5: '1.25rem', 6: '1.5rem', 8: '2rem', 10: '2.5rem', 12: '3rem', 16: '4rem', 20: '5rem', 24: '6rem' },
  radius: { none: '0', xs: '0.25rem', sm: '0.375rem', md: '0.5rem', lg: '0.625rem', full: '999px' },
  zIndex: { base: 1, dropdown: 40, sticky: 50, drawer: 70, modal: 80, toast: 90 },
  breakpoint: { mobile: '420px', tablet: '768px', laptop: '1024px', desktop: '1280px' },
  shadow: { panel: '0 18px 50px rgba(0,0,0,.38)', gold: '0 0 28px rgba(215,168,74,.22)', crystal: '0 0 32px rgba(53,185,255,.2)' },
  gradient: {
    page: 'linear-gradient(135deg, #050A13 0%, #07111F 48%, #102744 100%)',
    panel: 'linear-gradient(180deg, rgba(16,39,68,.92), rgba(7,17,31,.96))',
    gold: 'linear-gradient(135deg, #E8C56E 0%, #D7A84A 48%, #8A5A2B 100%)',
    crystal: 'linear-gradient(135deg, #8DDBFF 0%, #35B9FF 48%, #1677C8 100%)',
  },
  opacity: { disabled: 0.55, muted: 0.72, overlay: 0.78 },
  animation: { duration: { fast: '140ms', normal: '220ms', slow: '360ms' }, easing: { standard: 'cubic-bezier(.2,.8,.2,1)', entrance: 'cubic-bezier(.16,1,.3,1)' } },
} as const
export type RoyalTokens = typeof royalTokens
