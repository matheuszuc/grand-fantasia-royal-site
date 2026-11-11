import { useLocation } from 'react-router-dom'
import { ACTIVE_SEASON } from '../../config/season'
import Snowfall from './Snowfall'
import { snowDensityFor } from './seasonalRoutes'

export default function SeasonalEffects() {
  const { pathname } = useLocation()
  if (ACTIVE_SEASON !== 'christmas') return null
  const density = snowDensityFor(pathname)
  return density > 0 ? <Snowfall density={density} /> : null
}
