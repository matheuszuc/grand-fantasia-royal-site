import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest, getApiErrorMessage } from '../services/api'

type Transfer = {
  id: string
  oldEmail: string
  newEmail: string
  ticket: string
  note: string | null
  createdAt: string
  admin: { id: string; name: string; email: string } | null
}

type FoundAccount = {
  userId: string
  name: string
  email: string
  status: string
  gameLogin: string | null
  discord: { id: string; username: string | null; globalName: string | null; linkedAt: string | null } | null
  transferred: boolean
  lastTransferAt: string | null
  recentTransferWarning: boolean
  transfers: Transfer[]
}

type TransferResult = {
  email: string
  discordUnlinked: boolean
  resetLinkSent: boolean
  oldEmailNotified: boolean
  message: string
}

const dateTime = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export default function AdminAccountTransfer() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<FoundAccount | null>(null)
  const [newEmail, setNewEmail] = useState('')
  const [newEmailConfirmation, setNewEmailConfirmation] = useState('')
  const [ticket, setTicket] = useState('')
  const [note, setNote] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const [result, setResult] = useState<TransferResult | null>(null)
  const [error, setError] = useState('')
  const [criticalError, setCriticalError] = useState('')
  const [resendMessage, setResendMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  async function loadAccount(term: string) {
    setFound(await apiRequest<FoundAccount>(`/admin/account-transfer/account?search=${encodeURIComponent(term)}`))
  }

  function resetForm() {
    setNewEmail(''); setNewEmailConfirmation(''); setTicket(''); setNote(''); setReviewing(false)
  }

  async function findAccount(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true); setError(''); setCriticalError(''); setResendMessage(''); setFound(null); setResult(null); resetForm()
    try { await loadAccount(search.trim()) } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { inFlight.current = false; setBusy(false) }
  }

  function review(event: FormEvent) {
    event.preventDefault()
    if (!found) return
    setError('')
    if (!newEmail.trim() || !sameEmail(newEmail, newEmailConfirmation)) {
      setError('Os dois e-mails digitados são diferentes.'); return
    }
    if (sameEmail(newEmail, found.email)) {
      setError('O novo e-mail é igual ao e-mail atual da conta.'); return
    }
    if (!ticket.trim()) {
      setError('Informe o número ou link do ticket.'); return
    }
    setReviewing(true)
  }

  async function apply() {
    if (inFlight.current || !found) return
    inFlight.current = true
    setBusy(true); setError('')
    try {
      const response = await apiRequest<TransferResult>('/admin/account-transfer', {
        method: 'POST', csrf: true, timeoutMs: 60_000,
        body: {
          userId: found.userId,
          newEmail: newEmail.trim(),
          newEmailConfirmation: newEmailConfirmation.trim(),
          ticket: ticket.trim(),
          ...(note.trim() ? { note: note.trim() } : {}),
          confirmed: true,
        },
      })
      setResult(response)
      resetForm()
      await loadAccount(response.email)
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'PASSWORD_ROLLBACK_FAILED') setCriticalError(cause.message)
      else setError(getApiErrorMessage(cause))
      setReviewing(false)
    } finally { inFlight.current = false; setBusy(false) }
  }

  async function resendResetLink() {
    if (inFlight.current || !found) return
    if (!window.confirm(`Enviar um novo link de redefinição de senha para ${found.email}?\n\nO link anterior deixa de valer.`)) return
    inFlight.current = true
    setBusy(true); setError(''); setResendMessage('')
    try {
      const response = await apiRequest<{ message: string; email: string }>('/admin/account-transfer/resend-reset-link', {
        method: 'POST', csrf: true, timeoutMs: 60_000, body: { userId: found.userId },
      })
      setResendMessage(`${response.message} Enviado para ${response.email}.`)
    } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { inFlight.current = false; setBusy(false) }
  }

  const fieldClass = 'mt-2 block w-full rounded-xl border border-slate-600/70 bg-slate-950/60 px-4 py-3.5 text-base text-slate-100 outline-2 outline-offset-2 outline-transparent transition placeholder:text-slate-500 hover:border-slate-500 focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20'
  const cardClass = 'rounded-2xl border border-slate-600/50 bg-[rgb(var(--tone-plum-mid))]/95 p-5 shadow-[0_24px_70px_-35px_rgba(0,0,0,0.85)] sm:p-8'
  const primaryButton = 'rounded-xl bg-amber-400 px-6 py-3.5 font-semibold text-[rgb(var(--tone-plum-mid-2))] transition hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60'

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
          <h1 className="font-serif text-4xl font-semibold tracking-tight text-white sm:text-5xl">Trocar e-mail da conta</h1>
          <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-slate-400 sm:text-base">Transferência de titularidade aberta por ticket. O Discord é desvinculado automaticamente.</p>
        </div>

        <div className="space-y-5">
          <form className={cardClass} onSubmit={findAccount}>
            <div className="mb-5 border-b border-white/10 pb-5">
              <h2 className="text-lg font-semibold text-white">Localizar conta</h2>
            </div>
            <label className="block text-sm font-medium text-slate-200" htmlFor="account-search">E-mail ou login exato do jogo</label>
            <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-end">
              <input id="account-search" className={`${fieldClass} min-w-0 flex-1`} minLength={3} onChange={e => setSearch(e.target.value)} required value={search} />
              <button className={`${primaryButton} min-h-13`} disabled={busy} type="submit">Buscar</button>
            </div>
          </form>

          {found && <section className={cardClass}>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
              <h2 className="text-lg font-semibold text-white">Conta encontrada</h2>
              {found.transferred && <span className="rounded-full border border-sky-300/40 bg-sky-300/10 px-3 py-1 text-xs font-bold uppercase tracking-wide text-sky-200">Conta transferida</span>}
            </div>
            <div className="mb-6 grid gap-4 rounded-xl border border-white/10 bg-slate-950/40 p-4 text-sm sm:grid-cols-2 sm:p-5">
              <div><p className="text-slate-400">E-mail atual</p><p className="mt-1 break-all font-medium text-white">{found.email}</p></div>
              <div><p className="text-slate-400">Login do jogo</p><p className="mt-1 font-medium text-white">{found.gameLogin ?? 'Sem conta vinculada'}</p></div>
              <div><p className="text-slate-400">Discord vinculado</p><p className="mt-1 font-medium text-white">{found.discord ? `${found.discord.globalName ?? found.discord.username ?? found.discord.id} (${found.discord.id})` : 'Nenhum'}</p></div>
              <div><p className="text-slate-400">Última troca de e-mail</p><p className="mt-1 font-medium text-white">{found.lastTransferAt ? dateTime(found.lastTransferAt) : 'Nunca'}</p></div>
              <div><p className="text-slate-400">Status</p><p className="mt-1 font-medium text-white">{found.status}</p></div>
            </div>

            {found.transferred && <div className="mb-6 flex flex-col gap-3 rounded-xl border border-sky-300/30 bg-sky-300/5 p-4 text-sm text-sky-100 sm:flex-row sm:items-center sm:justify-between">
              <p>O novo dono não recebeu ou perdeu o link? Gere um novo para o e-mail atual.</p>
              <button className="shrink-0 rounded-lg border border-sky-300/50 px-4 py-2 font-semibold text-sky-100 hover:bg-sky-300/10 disabled:opacity-60" disabled={busy} onClick={resendResetLink} type="button">Reenviar link de redefinição de senha</button>
            </div>}
            {resendMessage && <p className="mb-6 rounded-xl border border-emerald-400/30 bg-emerald-950/40 p-4 text-sm text-emerald-100" role="status">{resendMessage}</p>}

            {found.recentTransferWarning && <p className="mb-6 rounded-xl border-2 border-amber-400/60 bg-amber-400/10 p-4 text-sm font-semibold text-amber-100" role="alert">
              Atenção: esta conta já foi transferida nos últimos 7 dias. Confirme com cuidado antes de trocar de novo.
            </p>}

            {!reviewing ? <form className="space-y-5" onSubmit={review} noValidate>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-200">Novo e-mail<input autoComplete="off" className={fieldClass} maxLength={254} onChange={e => setNewEmail(e.target.value)} required type="email" value={newEmail} /></label>
                <label className="block text-sm font-medium text-slate-200">Repita o novo e-mail<input autoComplete="off" className={fieldClass} maxLength={254} onChange={e => setNewEmailConfirmation(e.target.value)} onPaste={e => e.preventDefault()} required type="email" value={newEmailConfirmation} /></label>
              </div>
              <label className="block text-sm font-medium text-slate-200">Número ou link do ticket<input className={fieldClass} maxLength={300} onChange={e => setTicket(e.target.value)} required value={ticket} /></label>
              <label className="block text-sm font-medium text-slate-200">Observação<textarea className={`${fieldClass} min-h-24`} maxLength={1000} onChange={e => setNote(e.target.value)} value={note} /></label>
              <button className={`${primaryButton} w-full`} disabled={busy} type="submit">Revisar troca</button>
            </form> : <div className="space-y-5" role="group" aria-label="Confirmação final">
              <div className="rounded-xl border-2 border-red-400/50 bg-red-950/40 p-5 text-sm leading-6 text-red-50">
                <p className="mb-3 text-base font-semibold text-white">Confirme a troca</p>
                <p><span className="text-red-200/80">De:</span> <strong className="break-all">{found.email}</strong></p>
                <p><span className="text-red-200/80">Para:</span> <strong className="break-all">{newEmail.trim()}</strong></p>
                <p><span className="text-red-200/80">Ticket:</span> {ticket.trim()}</p>
                <ul className="mt-3 list-disc space-y-1 pl-5">
                  <li>Todas as sessões da conta serão encerradas.</li>
                  <li>{found.discord ? 'O Discord vinculado será desconectado.' : 'Nenhum Discord vinculado.'}</li>
                  <li>A senha atual deixa de valer no site e no jogo; o novo e-mail recebe um link para criar a senha.</li>
                  <li>O e-mail antigo recebe um aviso da troca.</li>
                </ul>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <button className={`${primaryButton} flex-1`} disabled={busy} onClick={apply} type="button">{busy ? 'Aplicando...' : 'Confirmar troca de e-mail'}</button>
                <button className="rounded-xl border border-slate-500/60 px-6 py-3.5 font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-60" disabled={busy} onClick={() => setReviewing(false)} type="button">Voltar</button>
              </div>
            </div>}
          </section>}

          {criticalError && <div className="rounded-2xl border-2 border-red-500 bg-red-950/80 p-5 text-red-50 sm:p-7" role="alert">
            <p className="mb-2 text-lg font-bold uppercase tracking-wide text-red-200">⚠ Ação manual necessária</p>
            <p className="text-sm leading-6">{criticalError}</p>
            {found && <p className="mt-3 text-sm">Conta afetada: <strong className="break-all">{found.email}</strong>{found.gameLogin ? <> · login do jogo <strong>{found.gameLogin}</strong></> : null}</p>}
          </div>}

          {error && <p className="rounded-xl border border-red-400/30 bg-red-950/50 p-4 text-sm text-red-100" role="alert">{error}</p>}

          {result && <section className="space-y-2 rounded-2xl border border-emerald-400/30 bg-[rgb(var(--tone-plum-mid))] p-5 text-sm shadow-lg sm:p-7" role="status">
            <h2 className="mb-3 text-lg font-semibold text-emerald-300">{result.message}</h2>
            <p>Novo e-mail: <strong className="break-all">{result.email}</strong></p>
            <p>Discord: {result.discordUnlinked ? 'desvinculado' : 'não havia vínculo'}</p>
            <p className={result.resetLinkSent ? '' : 'font-semibold text-amber-200'}>Link de redefinição de senha: {result.resetLinkSent ? 'enviado ao novo e-mail' : 'FALHOU — peça ao jogador para usar "Esqueci minha senha"'}</p>
            <p className={result.oldEmailNotified ? '' : 'font-semibold text-amber-200'}>Aviso ao e-mail antigo: {result.oldEmailNotified ? 'enviado' : 'FALHOU'}</p>
          </section>}

          {found && found.transfers.length > 0 && <section className={cardClass}>
            <h2 className="mb-4 text-lg font-semibold text-white">Histórico de transferências</h2>
            <ul className="space-y-3 text-sm">
              {found.transfers.map(transfer => <li className="rounded-xl border border-white/10 bg-slate-950/40 p-4" key={transfer.id}>
                <p className="text-slate-400">{dateTime(transfer.createdAt)} · {transfer.admin ? transfer.admin.name : 'admin removido'}</p>
                <p className="mt-1 break-all text-white">{transfer.oldEmail} → {transfer.newEmail}</p>
                <p className="mt-1 break-all text-slate-300">Ticket: {transfer.ticket}</p>
                {transfer.note && <p className="mt-1 whitespace-pre-wrap text-slate-300">{transfer.note}</p>}
              </li>)}
            </ul>
          </section>}
        </div>
      </main>
    </div>
  </div>
}
