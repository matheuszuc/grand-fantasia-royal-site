import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { apiRequest, getApiErrorMessage } from '../services/api'

type FoundUser = {
  userId: string
  name: string
  email: string
  status: string
  emailVerified: boolean
  gameLogin: string | null
  accumulatedUp: number
}

type PurchaseResult = {
  replay: boolean
  gameLogin: string | null
  amount: number
  externalReference: string
  previousAccumulatedUp: number | null
  newAccumulatedUp: number | null
  deliveryStatus: string
}

type RechargeAudit = {
  id: string; gameLogin: string; email: string; rcBefore: number | null; rcAdded: number
  rcAfter: number | null; externalReference: string; status: string; performedBy: string
  deliveredAt: string | null; createdAt: string
}
type AuditResponse = { audits: RechargeAudit[]; pagination: { page: number; totalPages: number; total: number } }
const statusLabel: Record<string, string> = {
  pending: 'Pendente', processing: 'Processando', delivered: 'Entregue',
  failed: 'Falhou', unknown_external_outcome: 'Resultado incerto'
}

const points = (value: number) => new Intl.NumberFormat('pt-BR').format(value)
const MAX_REFERENCE_LENGTH = 200

export default function AdminManualRewardPurchase() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<FoundUser | null>(null)
  const [amount, setAmount] = useState('')
  const [externalReference, setExternalReference] = useState('')
  const [confirmationText, setConfirmationText] = useState('')
  const [confirmationCode, setConfirmationCode] = useState('')
  const [result, setResult] = useState<PurchaseResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  // Chave de idempotencia de UMA intencao de recarga. Retries (timeout, rede, novo
  // clique) reenviam o mesmo valor; so muda apos 'delivered' ou "Nova recarga".
  const operationId = useRef<string | null>(null)
  const [operationOpen, setOperationOpen] = useState(false)
  const [auditSearch, setAuditSearch] = useState('')
  const [auditQuery, setAuditQuery] = useState('')
  const [auditPage, setAuditPage] = useState(1)
  const [audits, setAudits] = useState<AuditResponse | null>(null)
  const [selectedAudit, setSelectedAudit] = useState<RechargeAudit | null>(null)
  const [auditError, setAuditError] = useState('')
  const [auditRefresh, setAuditRefresh] = useState(0)

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(auditPage), limit: '20' })
    if (auditQuery) query.set('search', auditQuery)
    apiRequest<AuditResponse>(`/admin/manual-reward-purchase/audit?${query.toString()}`)
      .then(data => { if (active) { setAudits(data); setAuditError('') } })
      .catch(cause => { if (active) setAuditError(getApiErrorMessage(cause)) })
    return () => { active = false }
  }, [auditPage, auditQuery, auditRefresh])

  async function findPlayer(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true); setError(''); setFound(null); setResult(null)
    try {
      setFound(await apiRequest<FoundUser>(`/admin/manual-reward-purchase/user?search=${encodeURIComponent(search.trim())}`))
    } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { inFlight.current = false; setBusy(false) }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current || !found?.gameLogin) return
    const enteredCode = confirmationCode
    setConfirmationCode('')
    const parsedAmount = Number(amount)
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0 || parsedAmount > 1_000_000) {
      setError('Informe uma quantidade inteira entre 1 e 1.000.000.'); return
    }
    if (confirmationText !== found.gameLogin) {
      setError('Digite o login do jogo exatamente como exibido.'); return
    }
    if (!enteredCode) {
      setError('Digite o código de confirmação.'); return
    }
    const reference = externalReference.trim()
    if (!reference || reference.length > MAX_REFERENCE_LENGTH) {
      setError('Informe a referência externa (até 200 caracteres).'); return
    }
    const approved = window.confirm(`${found.gameLogin}\nRoyal Coin: +${points(parsedAmount)}\nEscala: ${points(found.accumulatedUp)} → ${points(found.accumulatedUp + parsedAmount)}\nReferência: ${reference}\n\nConfirmar compra externa?`)
    if (!approved) return
    operationId.current ??= crypto.randomUUID()
    setOperationOpen(true)
    inFlight.current = true; setBusy(true); setError(''); setResult(null)
    try {
      const response = await apiRequest<PurchaseResult>('/admin/manual-reward-purchase', {
        method: 'POST', csrf: true, timeoutMs: 60_000,
        body: { userId: found.userId, amount: parsedAmount, externalReference: reference, confirmationText, confirmationCode: enteredCode, operationId: operationId.current }
      })
      setResult(response)
      setAuditRefresh(value => value + 1)
      if (!response.replay && response.newAccumulatedUp !== null) setFound({ ...found, accumulatedUp: response.newAccumulatedUp })
      // Somente entrega confirmada encerra a operacao. pending/processing/failed/
      // unknown_external_outcome mantem o mesmo operationId (reenvio = replay).
      if (response.deliveryStatus === 'delivered') finishOperation()
    } catch (cause) {
      // Sem confirmacao: mantem operationId para que o retry seja replay seguro.
      setError(getApiErrorMessage(cause))
    }
    finally { inFlight.current = false; setBusy(false) }
  }

  function finishOperation() {
    operationId.current = null
    setOperationOpen(false)
    setAmount(''); setExternalReference(''); setConfirmationText(''); setConfirmationCode('')
  }

  function startNewOperation() {
    if (!window.confirm('A operação anterior não teve entrega confirmada. Confira a auditoria antes de continuar.\n\nIniciar uma NOVA recarga? Ela será tratada como outra compra.')) return
    finishOperation(); setResult(null); setError('')
  }

  const fieldClass = 'mt-2 block w-full rounded-xl border border-slate-600/70 bg-slate-950/60 px-4 py-3.5 text-base text-slate-100 outline-2 outline-offset-2 outline-transparent transition placeholder:text-slate-500 hover:border-slate-500 focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20'

  return <div className="relative min-h-screen overflow-hidden bg-[rgb(var(--tone-shell-alt))] px-4 pb-16 text-slate-100 sm:px-6">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(35,58,88,0.38),transparent_55%)]" />
    <div className="relative mx-auto max-w-4xl">
      <header className="flex items-center justify-between border-b border-white/10 py-5 sm:py-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/10 font-serif text-xl font-bold text-amber-300">R</span>
          <span className="text-sm font-semibold tracking-wide text-slate-200 sm:text-base">Grand Fantasia <span className="text-amber-300">Royal</span></span>
        </div>
        <button className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-amber-400" onClick={async () => { await logout(); navigate('/login', { replace: true }) }} type="button">Sair</button>
      </header>

      <main className="mx-auto max-w-2xl pt-12 sm:pt-16">
        <div className="mb-8 text-center sm:mb-10">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.22em] text-amber-300/85">Operações</p>
          <h1 className="font-serif text-4xl font-semibold tracking-tight text-white sm:text-5xl">Recarga manual</h1>
          <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-slate-400 sm:text-base">Realize recargas externas de forma segura para jogadores autorizados.</p>
        </div>

        <div className="space-y-5">
          <form className="rounded-2xl border border-slate-600/50 bg-[rgb(var(--tone-plum-mid))]/95 p-5 shadow-[0_24px_70px_-35px_rgba(0,0,0,0.85)] sm:p-8" onSubmit={findPlayer}>
            <div className="mb-5 border-b border-white/10 pb-5">
              <h2 className="text-lg font-semibold text-white">Localizar jogador</h2>
              <p className="mt-1 text-sm text-slate-400">Busque a conta antes de registrar a recarga.</p>
            </div>
            <label className="block text-sm font-medium text-slate-200" htmlFor="player-search">E-mail ou login exato do jogo</label>
            <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-end">
              <input id="player-search" className={`${fieldClass} min-w-0 flex-1`} minLength={3} onChange={e => setSearch(e.target.value)} required value={search} />
              <button className="min-h-13 rounded-xl bg-amber-400 px-7 py-3.5 font-semibold text-[rgb(var(--tone-plum-mid-2))] shadow-[0_6px_24px_-10px_rgba(251,191,36,0.8)] transition hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[rgb(var(--tone-plum-mid))] disabled:cursor-not-allowed disabled:opacity-60" disabled={busy} type="submit">Buscar</button>
            </div>
          </form>

          {found && <section className="rounded-2xl border border-slate-600/50 bg-[rgb(var(--tone-plum-mid))]/95 p-5 shadow-[0_24px_70px_-35px_rgba(0,0,0,0.85)] sm:p-8">
            <div className="mb-6 border-b border-white/10 pb-5">
              <h2 className="text-lg font-semibold text-white">Jogador encontrado</h2>
              <p className="mt-1 text-sm text-slate-400">Confira os dados antes de continuar.</p>
            </div>
            <div className="mb-7 grid gap-4 rounded-xl border border-white/10 bg-slate-950/40 p-4 text-sm sm:grid-cols-2 sm:p-5">
              <div><p className="text-slate-400">Jogador</p><p className="mt-1 font-medium text-white">{found.name}</p><p className="break-all text-slate-300">{found.email}</p></div>
              <div><p className="text-slate-400">Login do jogo</p><p className="mt-1 font-medium text-white">{found.gameLogin ?? 'Sem conta vinculada'}</p></div>
              <div><p className="text-slate-400">Status</p><p className="mt-1 font-medium text-white">{found.status}</p></div>
              <div><p className="text-slate-400">Escala atual</p><p className="mt-1 font-medium text-amber-300">{points(found.accumulatedUp)} pontos</p></div>
            </div>
            {found.status === 'active' && found.emailVerified && found.gameLogin ? <form className="space-y-5" onSubmit={submit}>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-200">Royal Coin<input className={fieldClass} max={1000000} min={1} onChange={e => setAmount(e.target.value)} required type="number" value={amount} /></label>
                <label className="block text-sm font-medium text-slate-200">Referência externa da compra<input className={fieldClass} maxLength={MAX_REFERENCE_LENGTH} onChange={e => setExternalReference(e.target.value)} placeholder="Ex.: Life (Wise)" required value={externalReference} /></label>
              </div>
              <label className="block text-sm font-medium text-slate-200">Confirme digitando o login<input className={fieldClass} onChange={e => setConfirmationText(e.target.value)} required value={confirmationText} /></label>
              <label className="block text-sm font-medium text-slate-200">Código de confirmação<input autoComplete="off" className={fieldClass} maxLength={200} onChange={e => setConfirmationCode(e.target.value)} required type="password" value={confirmationCode} /></label>
              <button className="w-full rounded-xl bg-amber-400 px-5 py-3.5 font-semibold text-[rgb(var(--tone-plum-mid-2))] transition hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[rgb(var(--tone-plum-mid))] disabled:cursor-not-allowed disabled:opacity-60" disabled={busy} type="submit">{busy ? 'Processando...' : 'CREDITAR ROYAL COIN + ESCALA'}</button>
              {operationOpen && <div className="flex flex-col gap-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100 sm:flex-row sm:items-center sm:justify-between">
                <p>Operação em andamento sem entrega confirmada. Reenviar repete a MESMA operação e nunca credita duas vezes.</p>
                <button className="shrink-0 rounded-lg border border-amber-300/50 px-4 py-2 font-semibold text-amber-200 hover:bg-amber-400/10 disabled:opacity-60" disabled={busy} onClick={startNewOperation} type="button">Nova recarga</button>
              </div>}
            </form> : <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm text-amber-200" role="alert">Jogador indisponível para esta operação.</p>}
          </section>}
          {error && <p className="rounded-xl border border-red-400/30 bg-red-950/50 p-4 text-sm text-red-100" role="alert">{error}</p>}
          {result && <section className="space-y-2 rounded-2xl border border-emerald-400/30 bg-[rgb(var(--tone-plum-mid))] p-5 text-sm shadow-lg sm:p-7" role="status">
            <h2 className="mb-3 text-lg font-semibold text-emerald-300">{result.replay ? 'Essa compra já havia sido registrada.' : 'Operação registrada'}</h2>
            <p>Jogador: {result.gameLogin}</p><p>Royal Coin: +{points(result.amount)}</p>
            {result.previousAccumulatedUp !== null && result.newAccumulatedUp !== null && <p>Escala: {points(result.previousAccumulatedUp)} → {points(result.newAccumulatedUp)}</p>}
            <p>Referência: {result.externalReference}</p><p>Entrega: {result.deliveryStatus}</p>
            {result.deliveryStatus === 'unknown_external_outcome' && <p className="mt-4 rounded-xl bg-red-900/60 p-4 font-semibold text-red-100">Resultado da entrega no jogo é incerto. NÃO repita esta compra. Faça a reconciliação da entrega.</p>}
            {['pending', 'failed', 'processing'].includes(result.deliveryStatus) && <p className="mt-4 rounded-xl bg-amber-400/10 p-4 text-amber-100">A compra foi registrada; a entrega ao jogo está pendente de processamento ou verificação.</p>}
          </section>}
      <section className="space-y-4 rounded-2xl border border-slate-600/50 bg-[rgb(var(--tone-plum-mid))]/95 p-5 shadow-lg sm:p-8">
        <h2 className="text-lg font-semibold">Auditoria de Recargas</h2>
        <form className="flex gap-2" onSubmit={event => { event.preventDefault(); setAuditPage(1); setAuditQuery(auditSearch.trim()) }}>
          <input aria-label="Buscar login ou e-mail" className="min-w-0 flex-1 rounded-sm bg-slate-800 p-3" onChange={event => setAuditSearch(event.target.value)} placeholder="Login ou e-mail" value={auditSearch} />
          <button className="rounded-sm bg-amber-500 px-4 font-semibold text-slate-950">Buscar</button>
        </form>
        {auditError && <p role="alert">{auditError}</p>}
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Data/Hora</th><th>Conta</th><th>RC adicionado</th><th>Status</th><th>Ação</th></tr></thead><tbody>
          {audits?.audits.map(audit => <tr className="border-t border-slate-700" key={audit.id}>
            <td className="p-2">{audit.status === 'delivered' ? 'Entregue em: ' : 'Registrado em: '}{audit.status === 'delivered' && !audit.deliveredAt ? 'horário indisponível' : new Date(audit.status === 'delivered' ? audit.deliveredAt! : audit.createdAt).toLocaleString('pt-BR')}</td><td className="p-2">{audit.gameLogin}</td>
            <td className="p-2">+{points(audit.rcAdded)} RC</td><td className="p-2">{statusLabel[audit.status] ?? audit.status}</td>
            <td className="p-2"><button className="text-amber-300 underline" onClick={() => setSelectedAudit(audit)}>Ver mais informações</button></td>
          </tr>)}</tbody></table></div>
        {audits?.audits.length === 0 && <p>Nenhuma recarga encontrada.</p>}
        <div className="flex justify-between"><button disabled={auditPage <= 1} onClick={() => setAuditPage(page => page - 1)}>Anterior</button><span>Página {auditPage} de {Math.max(1, audits?.pagination.totalPages ?? 1)}</span><button disabled={auditPage >= (audits?.pagination.totalPages ?? 1)} onClick={() => setAuditPage(page => page + 1)}>Próxima</button></div>
      </section>
      {selectedAudit && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation" onClick={() => setSelectedAudit(null)}>
        <section aria-label="Detalhes da recarga" aria-modal="true" className="w-full max-w-lg space-y-2 rounded-xl bg-slate-900 p-6" onClick={event => event.stopPropagation()} role="dialog">
          <h2 className="text-xl font-semibold">Comprovante de recarga</h2>
          <p>{selectedAudit.status === 'delivered' ? 'Entregue em' : 'Registrado em'}: {selectedAudit.status === 'delivered' && !selectedAudit.deliveredAt ? 'horário indisponível' : new Date(selectedAudit.status === 'delivered' ? selectedAudit.deliveredAt! : selectedAudit.createdAt).toLocaleString('pt-BR')}</p>
          <p>Conta: {selectedAudit.gameLogin}</p><p>E-mail: {selectedAudit.email}</p>
          <p>RC anterior: {selectedAudit.rcBefore === null ? 'aguardando confirmação' : `${points(selectedAudit.rcBefore)} RC`}</p>
          <p>RC adicionado: +{points(selectedAudit.rcAdded)} RC</p>
          <p>RC após entrega: {selectedAudit.rcAfter === null ? 'aguardando confirmação' : `${points(selectedAudit.rcAfter)} RC`}</p>
          <p>Referência externa: {selectedAudit.externalReference}</p><p>Realizado por: {selectedAudit.performedBy}</p>
          <p>Status: {statusLabel[selectedAudit.status] ?? selectedAudit.status}</p>
          {selectedAudit.status === 'unknown_external_outcome' && <p className="rounded-sm bg-red-900 p-3">Resultado externo requer verificação. Não utilize este registro como confirmação de saldo até a reconciliação.</p>}
          <button className="rounded-sm bg-amber-500 px-4 py-2 text-slate-950" onClick={() => setSelectedAudit(null)}>Fechar</button>
        </section>
      </div>}
        </div>
      </main>
    </div>
  </div>
}
