import { Link } from 'react-router-dom'
import privacyContent from '../../docs/legal/POLITICA-DE-PRIVACIDADE.md?raw'
import LegalDocument from '../components/legal/LegalDocument'
import PublicLayout from '../components/layout/PublicLayout'

export default function PrivacyPolicy() {
  return (
    <PublicLayout>
      <main className="legal-page">
        <nav className="legal-actions" aria-label="Navegação da página legal">
          <Link to="/register">Voltar ao cadastro</Link>
          <Link to="/">Ir para Home</Link>
          <Link to="/termos">Termos de Uso</Link>
        </nav>
        <LegalDocument content={privacyContent} label="Política de Privacidade" />
      </main>
    </PublicLayout>
  )
}
