import { useLocation } from 'react-router-dom'
import { ACTIVE_SEASON } from '../../config/season'
import { isAdminPath } from './seasonalRoutes'

const SEGMENT_WIDTH = 200
const SEGMENT_HEIGHT = 64
const SEGMENTS = 14
const START = { x: 0, y: 10 }
const CONTROL = { x: SEGMENT_WIDTH / 2, y: 44 }
const END = { x: SEGMENT_WIDTH, y: 10 }
const BULB_STOPS = [0.16, 0.38, 0.62, 0.84]
const BULB_COLORS = ['red', 'gold', 'green', 'frost'] as const

function pointAt(t: number) {
  const a = (1 - t) ** 2
  const b = 2 * (1 - t) * t
  const c = t ** 2
  return { x: a * START.x + b * CONTROL.x + c * END.x, y: a * START.y + b * CONTROL.y + c * END.y }
}

const ropePath = `M${START.x} ${START.y} Q${CONTROL.x} ${CONTROL.y} ${END.x} ${END.y}`
const bulbs = BULB_STOPS.map(pointAt)

function Segment({ index }: { index: number }) {
  return (
    <svg className="gfr-garland-segment" height={SEGMENT_HEIGHT} viewBox={`0 0 ${SEGMENT_WIDTH} ${SEGMENT_HEIGHT}`} width={SEGMENT_WIDTH}>
      <path className="gfr-garland-rope" d={ropePath} />
      <path className="gfr-garland-needles" d={ropePath} />
      <path className="gfr-garland-needles gfr-garland-needles--light" d={ropePath} />
      {bulbs.map((point, bulbIndex) => {
        const color = BULB_COLORS[(index * BULB_STOPS.length + bulbIndex) % BULB_COLORS.length]
        return (
          <g className={`gfr-garland-bulb gfr-garland-bulb--${color}`} key={bulbIndex} style={{ animationDelay: `${((index * 7 + bulbIndex * 3) % 10) * 0.23}s` }}>
            <circle className="gfr-garland-glow" cx={point.x} cy={point.y + 11} r="9" />
            <rect className="gfr-garland-cap" height="4" rx="1" width="5" x={point.x - 2.5} y={point.y + 2} />
            <ellipse className="gfr-garland-light" cx={point.x} cy={point.y + 11} rx="4" ry="5.5" />
          </g>
        )
      })}
      <g className="gfr-garland-ornament">
        <line x1={END.x} x2={END.x} y1={END.y} y2={END.y + 14} />
        <circle cx={END.x} cy={END.y + 22} r="8" />
        <circle className="gfr-garland-ornament-shine" cx={END.x - 2.6} cy={END.y + 19.4} r="2.2" />
        <path className="gfr-garland-bow" d={`M${END.x} ${END.y} l-9 -6 v12 z M${END.x} ${END.y} l9 -6 v12 z`} />
      </g>
    </svg>
  )
}

// Festao de pinheiro com luzes piscando, pendurado sob o cabecalho publico.
// So aparece na temporada de Natal, e nunca na area de gestao.
export default function Garland() {
  const { pathname } = useLocation()
  if (ACTIVE_SEASON !== 'christmas' || isAdminPath(pathname)) return null
  return (
    <div aria-hidden="true" className="gfr-garland">
      <div className="gfr-garland-track">
        {Array.from({ length: SEGMENTS }, (_, index) => <Segment index={index} key={index} />)}
      </div>
    </div>
  )
}
