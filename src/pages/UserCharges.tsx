import { useEffect, useState } from 'react'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import PixPaymentModal from '../features/store/components/PixPaymentModal'
import { listCurrentUserOrdersPage, openCurrentUserPix, type CreateOrderResponse, type UserOrderSummary } from '../features/store/services/storeApi'
import { getApiErrorMessage } from '../services/api'

const formatRc = (value: number) => new Intl.NumberFormat('pt-BR').format(value)
const formatDate = (value: string | null) => value ? new Date(value).toLocaleString('pt-BR') : '—'
const statusLabel: Record<string, string> = {
  pending_payment: 'Pendente', paid: 'Pago', fulfilled: 'Pago', expired: 'Expirado',
  cancelled: 'Cancelado', refunded: 'Reembolsado', chargeback: 'Chargeback', failed: 'Falhou'
}

export default function UserCharges() {
  const [page, setPage] = useState(1)
  const [orders, setOrders] = useState<UserOrderSummary[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [pix, setPix] = useState<CreateOrderResponse | null>(null)
  const [loadingOrder, setLoadingOrder] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    listCurrentUserOrdersPage(page).then(result => {
      if (active) { setOrders(result.orders); setTotalPages(Math.max(1, result.pagination.totalPages)); setError('') }
    }).catch(cause => { if (active) setError(getApiErrorMessage(cause)) })
    return () => { active = false }
  }, [page, refresh])

  async function openPix(orderNumber: string) {
    setLoadingOrder(orderNumber); setError('')
    try {
      const result = await openCurrentUserPix(orderNumber)
      if (result.order.status === 'pending_payment' && result.pix.status === 'pending' &&
          (result.pix.pixCopiaECola || result.pix.qrCodeImage)) setPix(result)
      setRefresh(value => value + 1)
    } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { setLoadingOrder(null) }
  }

  return <AuthenticatedLayout title="Cobranças" subtitle="Acompanhe seus pedidos e reabra uma cobrança Pix ativa.">
    <main className="panel-main space-y-4">
      {error && <p className="rounded border border-red-500 bg-red-950 p-3" role="alert">{error}</p>}
      <div className="overflow-x-auto rounded-xl border border-slate-700 bg-slate-900 p-4">
        <table className="w-full text-left text-sm"><thead><tr><th>Pedido</th><th>Pacote</th><th>Royal Coin</th><th>Valor</th><th>Data</th><th>Vencimento</th><th>Status</th><th>Ação</th></tr></thead><tbody>
          {orders.map(order => <tr className="border-t border-slate-700" key={order.id}>
            <td className="p-2 font-mono">{order.orderNumber}</td><td className="p-2">{order.packageName}</td>
            <td className="p-2">{formatRc(order.apAmount)}</td><td className="p-2">{order.formattedPrice}</td>
            <td className="p-2">{formatDate(order.createdAt)}</td><td className="p-2">{formatDate(order.expiresAt)}</td>
            <td className="p-2">{statusLabel[order.status] ?? order.status}</td>
            <td className="p-2">{['pending_payment', 'expired'].includes(order.status) && order.paymentProvider === 'woovi' &&
              <button className="text-amber-300 underline disabled:opacity-50" disabled={loadingOrder !== null} onClick={() => openPix(order.orderNumber)}>{loadingOrder === order.orderNumber ? 'Consultando...' : 'Abrir Pix'}</button>}</td>
          </tr>)}</tbody></table>
        {orders.length === 0 && <p className="p-4">Nenhuma cobrança encontrada.</p>}
      </div>
      <div className="flex justify-between"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Anterior</button><span>Página {page} de {totalPages}</span><button disabled={page >= totalPages} onClick={() => setPage(value => value + 1)}>Próxima</button></div>
    </main>
    {pix && <PixPaymentModal kicker="Cobrança Pix" onClose={() => { setPix(null); setRefresh(value => value + 1) }} order={pix}
      summaryRows={[{ label: 'Pacote', value: pix.order.packageName }, { label: 'Royal Coin', value: formatRc(pix.order.rewardAmount) },
        { label: 'Valor', value: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: pix.order.currency }).format(pix.order.amountCents / 100) }]} />}
  </AuthenticatedLayout>
}
