import { useSeason } from './SeasonProvider'

// Two small SVG bursts. CSS pauses the animation for reduced motion.
export function Fireworks() {
  const season = useSeason()
  if (season !== 'new-year') return null
  return (
    <div className="ny-fireworks" aria-hidden="true">
      {[0, 1].map(side => (
        <svg key={side} viewBox="-60 -60 120 120" fill="none" strokeLinecap="round">
          {Array.from({ length: 36 }, (_, i) => (
            <path key={i} d={i % 2 ? 'M0 -15 L0 -36 M0 -42 v-1' : 'M0 -21 L0 -48 M0 -54 v-1'}
              stroke={i % 3 ? '#ffdf85' : 'white'} transform={`rotate(${i * 10})`} />
          ))}
        </svg>
      ))}
    </div>
  )
}
