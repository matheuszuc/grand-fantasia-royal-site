import { Component, type ReactNode } from 'react'

export default class PurchaseErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="panel-main public-panel-page">
          <section className="panel-state" role="alert">
            <h1>Não foi possível exibir a Loja</h1>
            <p>Se você acabou de gerar um Pix, confira seus pedidos antes de tentar novamente. Se precisar, contate o suporte.</p>
            <a href="/painel">Voltar ao painel</a>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}
