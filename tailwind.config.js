/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        royal: {
          ink: 'var(--gfr-color-ink)', navy: 'var(--gfr-color-navy-900)', panel: 'var(--gfr-color-navy-800)', blue: 'var(--gfr-color-royal-500)', crystal: 'var(--gfr-color-crystal-500)', gold: 'var(--gfr-color-gold-500)', bronze: 'var(--gfr-color-bronze-500)', silver: 'var(--gfr-color-silver-300)', white: 'var(--gfr-color-white-soft)', muted: 'var(--gfr-color-text-muted)',
        },
        midnight: { DEFAULT: 'var(--midnight)', 2: 'var(--midnight-2)' },
        panel: { DEFAULT: 'var(--panel)', 2: 'var(--panel-2)' },
        gold: { DEFAULT: 'var(--gold)', bright: 'var(--gold-bright)', dim: 'var(--gold-dim)' },
        crystal: { DEFAULT: 'var(--crystal)', dim: 'var(--crystal-dim)' },
        parchment: { DEFAULT: 'var(--parchment)', dim: 'var(--parchment-dim)' },
        ink: 'var(--ink)',
        hairline: 'var(--hairline)',
      },
      borderColor: { hairline: 'var(--hairline)' },
      fontFamily: { display: ['var(--gfr-font-display)'], sans: ['var(--gfr-font-body)'], decorative: ['var(--gfr-font-decorative)'], mono: ['var(--gfr-font-mono)'] },
      borderRadius: { royal: 'var(--gfr-radius-md)' },
      boxShadow: { royal: 'var(--gfr-shadow-panel)', gold: 'var(--gfr-shadow-gold)', crystal: 'var(--gfr-shadow-crystal)' },
      screens: { mobile: '420px', tablet: '768px', laptop: '1024px', desktop: '1280px' },
    },
  },
  plugins: [],
}
