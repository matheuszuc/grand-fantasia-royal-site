import { useState } from 'react'
import { AdminField, AdminPageHeader, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import { adminApi } from '../features/admin/services/adminApi'
import type { ManualRewardPurchaseUser, ManualRewardPurchaseResponse } from '../features/admin/types/adminTypes'
import AdminLayout from '../layouts/AdminLayout'
import { getApiErrorMessage } from '../services/api'

export default function AdminManualRewardPurchase() {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<ManualRewardPurchaseUser>()
  const [amount, setAmount] = useState('')
  const [externalReference, setExternalReference] = useState('')
  const [confirmationText, setConfirmationText] = useState('')
  const [result, setResult] = useState<ManualRewardPurchaseResponse>()
  const [error, setError] = useState<string>()
  const [isSearching, setIsSearching] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function lookup() {
    if (!search.trim()) return
    setError(undefined)
    setResult(undefined)
    setIsSearching(true)
    try {
      const response = await adminApi.findManualRewardPurchaseUser(search.trim())
      setSelected(response.user)
      setConfirmationText('')
    } catch (cause) {
      setSelected(undefined)
      setError(getApiErrorMessage(cause))
    } finally {
      setIsSearching(false)
    }
  }

  async function submit() {
    if (!selected?.gameLogin) return
    const parsedAmount = Number(amount)
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      setError('Informe uma quantidade inteira e positiva de Royal Coin.')
      return
    }
    if (!externalReference.trim()) {
      setError('Informe a referência única do pagamento externo.')
      return
    }
    if (confirmationText.trim() !== selected.gameLogin) {
      setError('Digite exatamente o login do jogo para confirmar.')
      return
    }

    const confirmed = window.confirm(
      `Confirmar ${parsedAmount.toLocaleString('pt-BR')} Royal Coin para ${selected.gameLogin}? O mesmo valor será adicionado à Escala.`,
    )
    if (!confirmed) return

    setError(undefined)
    setResult(undefined)
    setIsSubmitting(true)
    try {
      const response = await adminApi.createManualRewardPurchase({
        userId: selected.id,
        amount: parsedAmount,
        externalReference: externalReference.trim(),
        confirmationText: confirmationText.trim(),
      })
      setResult(response)
      setAmount('')
      setExternalReference('')
      setConfirmationText('')
      const refreshed = await adminApi.findManualRewardPurchaseUser(selected.gameLogin)
      setSelected(refreshed.user)
    } catch (cause) {
      setError(getApiErrorMessage(cause))
    } finally {
      setIsSubmitting(false)
    }
  }

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader
      eyebrow="Operação restrita"
      title="Recarga manual + Escala"
      subtitle="Uma única ação credita Royal Coin no jogo e adiciona o mesmo valor ao progresso da Escala."
    />

    <form className="admin-filter-bar" onSubmit={(event) => { event.preventDefault(); void lookup() }}>
      <div className="admin-filter-fields">
        <AdminField label="E-mail ou login do jogo">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="player@email.com ou login" />
        </AdminField>
      </div>
      <div className="admin-filter-actions">
        <button className="admin-button admin-button--primary" disabled={isSearching} type="submit">
          {isSearching ? 'Buscando...' : 'Buscar jogador'}
        </button>
      </div>
    </form>

    {error ? <div className="panel-state panel-state-error" role="alert">{error}</div> : null}

    {selected ? <>
      <AdminTableShell>
        <table className="admin-table">
          <thead><tr><th>Jogador</th><th>E-mail</th><th>Login do jogo</th><th>Status</th><th>Escala atual</th></tr></thead>
          <tbody><tr>
            <td><strong>{selected.name}</strong></td>
            <td>{selected.email}</td>
            <td className="font-mono">{selected.gameLogin ?? 'Sem conta vinculada'}</td>
            <td><AdminStatusBadge value={selected.status} /></td>
            <td>{selected.currentPoints.toLocaleString('pt-BR')} pontos</td>
          </tr></tbody>
        </table>
      </AdminTableShell>

      {selected.gameLogin ? <form className="admin-filter-bar" onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <div className="admin-filter-fields">
          <AdminField label="Royal Coin / pontos da Escala">
            <input inputMode="numeric" min="1" max="10000000" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="40000" />
          </AdminField>
          <AdminField label="Referência única do pagamento">
            <input maxLength={120} value={externalReference} onChange={(event) => setExternalReference(event.target.value)} placeholder="ID da transação externa" />
          </AdminField>
          <AdminField label={`Confirme digitando: ${selected.gameLogin}`}>
            <input autoComplete="off" value={confirmationText} onChange={(event) => setConfirmationText(event.target.value)} />
          </AdminField>
        </div>
        <div className="admin-filter-actions">
          <button className="admin-button admin-button--primary" disabled={isSubmitting} type="submit">
            {isSubmitting ? 'Processando...' : 'Creditar Royal Coin + Escala'}
          </button>
        </div>
      </form> : <div className="panel-state panel-state-error">Este usuário não possui uma conta do jogo vinculada.</div>}
    </> : null}

    {result ? <div className="panel-state" role="status">
      <div>
        <strong>{result.replay ? 'Operação já registrada anteriormente.' : 'Operação registrada.'}</strong>
        <div>{result.amount.toLocaleString('pt-BR')} Royal Coin · Escala: {result.currentPoints.toLocaleString('pt-BR')} pontos</div>
        <div>Entrega no jogo: <AdminStatusBadge value={result.gameDeliveryStatus} /></div>
        {result.gameDeliveryStatus === 'unknown_external_outcome'
          ? <div>Resultado externo incerto: não repita a recarga. Faça a reconciliação da entrega.</div>
          : null}
      </div>
    </div> : null}
  </main></AdminLayout>
}
