import { useCallback, useState } from 'react'
import { useTranslation } from '../i18n'
import { formatCurrencyFromCents } from '../data/storePackages'
import { AdminDataState, AdminField, AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import { useAdminQuery } from '../features/admin/hooks/useAdminQuery'
import { adminApi } from '../features/admin/services/adminApi'
import type { AdminListQuery } from '../features/admin/types/adminTypes'
import AdminLayout from '../layouts/AdminLayout'

const initialFilters = { search: '', status: '', provider: '', dateFrom: '', dateTo: '' }
const orderStatuses = ['pending_payment', 'paid', 'approved_held', 'fulfilled', 'cancelled', 'expired', 'failed', 'refunded']

function localDayBoundary(value: string, daysToAdd = 0) {
  if (!value) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setHours(0, 0, 0, 0)
  date.setFullYear(year, month - 1, day + daysToAdd)
  return date.toISOString()
}

export default function AdminOrders() {
  const { t, lang, formatAmount } = useTranslation(); const a = t.admin
  const [draft, setDraft] = useState(initialFilters)
  const [query, setQuery] = useState<AdminListQuery>({ page: 1, pageSize: 20 })
  const load = useCallback(() => adminApi.getOrders(query), [query])
  const { data, error, isLoading, retry } = useAdminQuery(load, [load])
  const date = (value: string | null) => value ? new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : a.noDataLabel
  const apply = () => {
    const { dateFrom, dateTo, ...filters } = draft
    setQuery({
      page: 1,
      pageSize: 20,
      ...filters,
      dateFrom: localDayBoundary(dateFrom),
      dateToExclusive: localDayBoundary(dateTo, 1),
    })
  }
  const clear = () => { setDraft(initialFilters); setQuery({ page: 1, pageSize: 20 }) }
  const identifierCell = (value: string | null, label: string) => <td>
    <code className="font-mono text-xs break-all" title={value ?? undefined}>{value ?? a.noDataLabel}</code>
    {value ? <button aria-label={`Copiar ${label}`} className="admin-copy-id" onClick={() => { void navigator.clipboard?.writeText(value).catch(() => undefined) }} type="button">Copiar</button> : null}
  </td>

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader eyebrow={a.ordersKicker} title={a.ordersTitle} subtitle={a.ordersSubtitle} />
    <AdminFilterBar clearLabel={a.clearFilters} onClear={clear} onSubmit={apply} submitLabel={a.applyFilters}>
      <AdminField label={a.searchLabel}><input onChange={(e) => setDraft({ ...draft, search: e.target.value })} placeholder={a.orderSearchPlaceholder} value={draft.search} /></AdminField>
      <AdminField label={a.orderStatusLabel}><select onChange={(e) => setDraft({ ...draft, status: e.target.value })} value={draft.status}><option value="">{a.allLabel}</option>{orderStatuses.map((status) => <option key={status} value={status}>{status === 'approved_held' ? t.charges.statuses[status] : status}</option>)}</select></AdminField>
      <AdminField label={a.providerLabel}><input onChange={(e) => setDraft({ ...draft, provider: e.target.value })} placeholder="ex.: woovi" value={draft.provider} /></AdminField>
      <AdminField label={a.dateFromLabel}><input onChange={(e) => setDraft({ ...draft, dateFrom: e.target.value })} type="date" value={draft.dateFrom} /></AdminField>
      <AdminField label={a.dateToLabel}><input onChange={(e) => setDraft({ ...draft, dateTo: e.target.value })} type="date" value={draft.dateTo} /></AdminField>
    </AdminFilterBar>
    <AdminDataState emptyLabel={a.ordersEmpty} error={error} isEmpty={!data?.orders.length} isLoading={isLoading} loadingLabel={a.ordersLoading} onRetry={retry} retryLabel={a.retry} />
    {data?.orders.length ? <><AdminTableShell><table className="admin-table"><thead><tr><th>Pedido GF Royal</th><th>{a.userLabel}</th><th>{a.packageLabel}</th><th>Royal Coin</th><th>{a.amountLabel}</th><th>{a.providerLabel}</th><th>{a.statusLabel}</th><th>TXID Pix</th><th>Identificador Woovi</th><th>{a.createdAtLabel}</th><th>Expira em</th><th>{a.paidAtLabel}</th></tr></thead><tbody>{data.orders.map((order) => <tr key={order.id}>{identifierCell(order.orderNumber, 'pedido GF Royal')}<td><strong>{order.userName}</strong><small className="admin-cell-secondary">{order.userEmail}</small></td><td>{order.packageName}</td><td>{formatAmount(order.rewardAmount)}</td><td>{formatCurrencyFromCents(order.amountCents, order.currency)}</td><td>{order.provider ?? a.noDataLabel}</td><td><AdminStatusBadge value={order.status} /></td>{identifierCell(order.txid, 'TXID Pix')}{identifierCell(order.externalPaymentId, 'identificador Woovi')}<td>{date(order.createdAt)}</td><td>{date(order.expiresAt)}</td><td>{date(order.paidAt)}</td></tr>)}</tbody></table></AdminTableShell><AdminPagination nextLabel={a.nextPage} onPageChange={(page) => setQuery({ ...query, page })} pageLabel={a.pageOf} pagination={data.pagination} previousLabel={a.previousPage} /></> : null}
  </main></AdminLayout>
}
