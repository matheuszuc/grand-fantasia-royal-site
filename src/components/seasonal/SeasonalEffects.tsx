import { useLocation } from 'react-router-dom'
import { ACTIVE_SEASON } from '../../config/season'
import Snowfall from './Snowfall'

// Areas de trabalho (painel/admin) recebem menos neve para nao atrapalhar a leitura.
const WORKSPACE_PREFIXES = ['/painel', '/dashboard', '/admin', '/gestao']

export default function SeasonalEffects() {
  const { pathname } = useLocation()
  if (ACTIVE_SEASON !== 'christmas') return null
  const isWorkspace = WORKSPACE_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  return <Snowfall density={isWorkspace ? 0.35 : 1} />
}
