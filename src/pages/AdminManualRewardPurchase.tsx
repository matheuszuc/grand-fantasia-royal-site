import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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

const points = (value: number) => new Intl.NumberFormat('pt-BR').format(value)

export default function AdminManualRewardPurchase() {
  const { user, logout } = useAuth()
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
    const approved = window.confirm(`${found.gameLogin}\nRoyal Coin: +${points(parsedAmount)}\nEscala: ${points(found.accumulatedUp)} → ${points(found.accumulatedUp + parsedAmount)}\nReferência: ${externalReference.trim()}\n\nConfirmar compra externa?`)
    if (!approved) return
    inFlight.current = true; setBusy(true); setError(''); setResult(null)
    try {
      const response = await apiRequest<PurchaseResult>('/admin/manual-reward-purchase', {
        method: 'POST', csrf: true, timeoutMs: 60_000,
        body: { userId: found.userId, amount: parsedAmount, externalReference: externalReference.trim(), confirmationText, confirmationCode: enteredCode }
      })
      setResult(response)
      if (!response.replay && response.newAccumulatedUp !== null) setFound({ ...found, accumulatedUp: response.newAccumulatedUp })
    } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { inFlight.current = false; setBusy(false) }
  }

  return <div className="min-h-screen bg-slate-950 px-4 py-8 text-white">
    <main className="mx-auto max-w-2xl space-y-6">
      <header className="flex items-center justify-between gap-3">
        <div><p className="text-sm text-amber-300">Grand Fantasia Royal</p><h1 className="text-2xl font-semibold">Recarga manual</h1></div>
        <nav className="flex gap-4 text-sm"><Link to="/admin/recarga-manual">Recarga manual</Link><button onClick={async () => { await logout(); navigate('/login', { replace: true }) }}>Sair</button></nav>
      </header>
      {user?.role === 'ADMIN' && <Link className="text-sm text-amber-300 underline" to="/admin">Voltar ao painel admin</Link>}
      <form className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-5" onSubmit={findPlayer}>
        <label className="block text-sm" htmlFor="player-search">E-mail ou login exato do jogo</label>
        <div className="flex gap-2"><input id="player-search" className="min-w-0 flex-1 rounded bg-slate-800 p-3" minLength={3} onChange={e => setSearch(e.target.value)} required value={search} /><button className="rounded bg-amber-500 px-4 font-semibold text-slate-950 disabled:opacity-50" disabled={busy}>Buscar</button></div>
      </form>
      {found && <section className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
        <div><h2 className="text-lg font-semibold">Jogador encontrado</h2><p>{found.name} · {found.email}</p><p>Login: <strong>{found.gameLogin ?? 'Sem conta vinculada'}</strong></p><p>Status: {found.status} · Escala atual: {points(found.accumulatedUp)} pontos</p></div>
        {found.status === 'active' && found.emailVerified && found.gameLogin ? <form className="space-y-3" onSubmit={submit}>
          <label className="block">Royal Coin<input className="mt-1 block w-full rounded bg-slate-800 p-3" max={1000000} min={1} onChange={e => setAmount(e.target.value)} required type="number" value={amount} /></label>
          <label className="block">Referência externa da compra<input className="mt-1 block w-full rounded bg-slate-800 p-3" maxLength={100} minLength={3} onChange={e => setExternalReference(e.target.value)} required value={externalReference} /></label>
          <label className="block">Confirme digitando o login<input className="mt-1 block w-full rounded bg-slate-800 p-3" onChange={e => setConfirmationText(e.target.value)} required value={confirmationText} /></label>
          <label className="block">Código de confirmação<input autoComplete="off" className="mt-1 block w-full rounded bg-slate-800 p-3" maxLength={200} onChange={e => setConfirmationCode(e.target.value)} required type="password" value={confirmationCode} /></label>
          <button className="rounded bg-amber-500 px-5 py-3 font-bold text-slate-950 disabled:opacity-50" disabled={busy} type="submit">{busy ? 'Processando...' : 'CREDITAR ROYAL COIN + ESCALA'}</button>
        </form> : <p role="alert">Jogador indisponível para esta operação.</p>}
      </section>}
      {error && <p className="rounded border border-red-500 bg-red-950 p-4" role="alert">{error}</p>}
      {result && <section className="space-y-2 rounded border border-emerald-500 bg-slate-900 p-5" role="status">
        <h2 className="text-lg font-semibold">{result.replay ? 'Essa compra já havia sido registrada.' : 'Operação registrada'}</h2>
        <p>Jogador: {result.gameLogin}</p><p>Royal Coin: +{points(result.amount)}</p>
        {result.previousAccumulatedUp !== null && result.newAccumulatedUp !== null && <p>Escala: {points(result.previousAccumulatedUp)} → {points(result.newAccumulatedUp)}</p>}
        <p>Referência: {result.externalReference}</p><p>Entrega: {result.deliveryStatus}</p>
        {result.deliveryStatus === 'unknown_external_outcome' && <p className="rounded bg-red-900 p-3 font-bold">Resultado da entrega no jogo é incerto. NÃO repita esta compra. Faça a reconciliação da entrega.</p>}
        {['pending', 'failed', 'processing'].includes(result.deliveryStatus) && <p>A compra foi registrada; a entrega ao jogo está pendente de processamento ou verificação.</p>}
      </section>}
    </main>
  </div>
}
