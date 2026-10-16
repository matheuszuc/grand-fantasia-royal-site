import { useEffect, useState } from 'react'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import PixPaymentModal from '../features/store/components/PixPaymentModal'
import { listCurrentUserOrdersPage, openCurrentUserPix, type CreateOrderResponse, type UserOrderSummary } from '../features/store/services/storeApi'
import { getApiErrorMessage } from '../services/api'
import { useTranslation } from '../i18n'
import { canOpenPixCharge } from '../features/store/services/pixChargeVisibility'

export default function UserCharges() {
  const { lang, t, formatAmount } = useTranslation()
  const copy = t.charges
  const locale = lang === 'es' ? 'es-ES' : lang === 'fr' ? 'fr-FR' : lang
  const formatDate = (value: string | null) => value ? new Date(value).toLocaleString(locale) : '—'
  const formatCurrency = (cents: number, currency: string) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100)
  const [page, setPage] = useState(1)
  const [orders, setOrders] = useState<UserOrderSummary[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [pix, setPix] = useState<CreateOrderResponse | null>(null)
  const [loadingOrder, setLoadingOrder] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    listCurrentUserOrdersPage(page).then(result => {
      if (active) {
        setOrders(result.orders)
        setTotalPages(Math.max(1, result.pagination.totalPages))
        setLoading(false)
      }
    }).catch(cause => {
      if (active) {
        setError(getApiErrorMessage(cause) || copy.loadError)
        setLoading(false)
      }
    })
    return () => { active = false }
  }, [page, refresh, copy.loadError])

  async function openPix(orderNumber: string) {
    setLoadingOrder(orderNumber)
    setError('')
    try {
      const result = await openCurrentUserPix(orderNumber)
      if (result.order.status === 'pending_payment' && result.pix.status === 'pending' &&
          (result.pix.pixCopiaECola || result.pix.qrCodeImage)) setPix(result)
      setRefresh(value => value + 1)
    } catch (cause) { setError(getApiErrorMessage(cause)) }
    finally { setLoadingOrder(null) }
  }

  return <AuthenticatedLayout title={copy.title} subtitle={copy.subtitle}>
    <main className="panel-main space-y-4">
      {loading && <p role="status">{copy.loading}</p>}
      {!loading && error && <div role="alert" className="rounded-sm border border-red-500 bg-red-950 p-3">
        <p>{error}</p><button className="mt-2 underline" onClick={() => setRefresh(value => value + 1)}>{copy.retry}</button>
      </div>}
      {!loading && !error && orders.length === 0 && <p role="status">{copy.empty}</p>}
      {!loading && !error && orders.length > 0 && <>
        <div className="overflow-x-auto rounded-xl border border-slate-700 bg-slate-900 p-4">
          <table className="w-full text-left text-sm"><thead><tr><th>{copy.order}</th><th>{copy.package}</th><th>{copy.royalCoin}</th><th>{copy.amount}</th><th>{copy.createdAt}</th><th>{copy.expiresAt}</th><th>{copy.status}</th><th>{copy.action}</th></tr></thead><tbody>
            {orders.map(order => <tr className="border-t border-slate-700" key={order.id}>
              <td className="p-2 font-mono">{order.orderNumber}</td><td className="p-2">{order.packageName}</td>
              <td className="p-2">{formatAmount(order.apAmount)}</td><td className="p-2">{formatCurrency(order.priceCents, order.currency)}</td>
              <td className="p-2">{formatDate(order.createdAt)}</td><td className="p-2">{formatDate(order.expiresAt)}</td>
              <td className="p-2">{copy.statuses[order.status] ?? order.status}</td>
              <td className="p-2">{canOpenPixCharge(order.status, order.paymentProvider) &&
                <button className="text-amber-300 underline disabled:opacity-50" disabled={loadingOrder !== null} onClick={() => openPix(order.orderNumber)}>{loadingOrder === order.orderNumber ? copy.opening : copy.openPix}</button>}</td>
            </tr>)}</tbody></table>
        </div>
        <div className="flex justify-between"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>{copy.previous}</button><span>{copy.page} {page} {copy.of} {totalPages}</span><button disabled={page >= totalPages} onClick={() => setPage(value => value + 1)}>{copy.next}</button></div>
      </>}
    </main>
    {pix && <PixPaymentModal kicker={copy.pixCharge} onClose={() => { setPix(null); setRefresh(value => value + 1) }} order={pix}
      summaryRows={[{ label: copy.package, value: pix.order.packageName }, { label: copy.royalCoin, value: formatAmount(pix.order.rewardAmount) },
        { label: copy.amount, value: formatCurrency(pix.order.amountCents, pix.order.currency) }]} />}
  </AuthenticatedLayout>
}
