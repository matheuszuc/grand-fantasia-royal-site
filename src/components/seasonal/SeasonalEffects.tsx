import { useSeason } from './SeasonProvider'
import { useLocation } from 'react-router-dom'
import Snowfall from './Snowfall'
import { snowDensityFor } from './seasonalRoutes'

export default function SeasonalEffects() {
  const { pathname } = useLocation()
  if (useSeason() !== 'christmas') return null
  const density = snowDensityFor(pathname)
  return density > 0 ? <Snowfall density={density} /> : null
}
