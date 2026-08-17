import { Link } from 'react-router-dom'
import termsContent from '../../docs/legal/TERMOS-DE-USO.md?raw'
import LegalDocument from '../components/legal/LegalDocument'
import PublicLayout from '../components/layout/PublicLayout'

export default function TermsOfUse() {
  return (
    <PublicLayout>
      <main className="legal-page">
        <nav className="legal-actions" aria-label="Navegação da página legal">
          <Link to="/register">Voltar ao cadastro</Link>
          <Link to="/">Ir para Home</Link>
          <Link to="/privacidade">Política de Privacidade</Link>
        </nav>
        <LegalDocument content={termsContent} label="Termos de Uso" />
      </main>
    </PublicLayout>
  )
}
