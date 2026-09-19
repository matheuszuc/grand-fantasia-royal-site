import { useCallback, useState } from 'react'
import { useTranslation } from '../i18n'
import { AdminDataState, AdminField, AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import { useAdminQuery } from '../features/admin/hooks/useAdminQuery'
import { adminApi } from '../features/admin/services/adminApi'
import type { AdminListQuery } from '../features/admin/types/adminTypes'
import AdminLayout from '../layouts/AdminLayout'

const initialFilters = { status: '', source: '', itemId: '', gameLogin: '', dateFrom: '', dateTo: '' }

export default function AdminGameDeliveries() {
  const { t, lang } = useTranslation()
  const a = t.admin
  const [draft, setDraft] = useState(initialFilters)
  const [query, setQuery] = useState<AdminListQuery>({ page: 1, pageSize: 20 })
  const load = useCallback(() => adminApi.getGameDeliveries(query), [query])
  const { data, error, isLoading, retry } = useAdminQuery(load, [load])
  const date = (value: string | null) => value ? new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : a.noDataLabel
  const apply = () => setQuery({ page: 1, pageSize: 20, ...draft })
  const clear = () => { setDraft(initialFilters); setQuery({ page: 1, pageSize: 20 }) }
  const origin = (source: string) => source === 'daily_login' ? a.dailyLoginOrigin : source === 'battle_pass' ? a.battlePassOrigin : source === 'reward_scale' ? a.rewardScaleOrigin : source === 'credit_purchase' ? a.purchaseOrigin : source

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader eyebrow={a.deliveriesKicker} title={a.deliveriesTitle} subtitle={a.deliveriesSubtitle} />
    <AdminFilterBar clearLabel={a.clearFilters} onClear={clear} onSubmit={apply} submitLabel={a.applyFilters}>
      <AdminField label={a.deliveryStatusLabel}><select onChange={(e) => setDraft({ ...draft, status: e.target.value })} value={draft.status}><option value="">{a.allLabel}</option>{['pending', 'processing', 'delivered', 'failed'].map((status) => <option key={status}>{status}</option>)}</select></AdminField>
      <AdminField label={a.originLabel}><select onChange={(e) => setDraft({ ...draft, source: e.target.value })} value={draft.source}><option value="">{a.allLabel}</option><option value="daily_login">{a.dailyLoginOrigin}</option><option value="battle_pass">{a.battlePassOrigin}</option><option value="reward_scale">{a.rewardScaleOrigin}</option><option value="credit_purchase">{a.purchaseOrigin}</option></select></AdminField>
      <AdminField label={a.itemIdLabel}><input min="1" onChange={(e) => setDraft({ ...draft, itemId: e.target.value })} type="number" value={draft.itemId} /></AdminField>
      <AdminField label={a.gameLoginLabel}><input onChange={(e) => setDraft({ ...draft, gameLogin: e.target.value })} value={draft.gameLogin} /></AdminField>
      <AdminField label={a.dateFromLabel}><input onChange={(e) => setDraft({ ...draft, dateFrom: e.target.value })} type="date" value={draft.dateFrom} /></AdminField>
      <AdminField label={a.dateToLabel}><input onChange={(e) => setDraft({ ...draft, dateTo: e.target.value })} type="date" value={draft.dateTo} /></AdminField>
    </AdminFilterBar>
    <AdminDataState emptyLabel={a.deliveriesEmpty} error={error} isEmpty={!data?.deliveries.length} isLoading={isLoading} loadingLabel={a.deliveriesLoading} onRetry={retry} retryLabel={a.retry} />
    {data?.deliveries.length ? <>
      <AdminTableShell><table className="admin-table"><thead><tr><th>{a.idLabel}</th><th>{a.userLabel}</th><th>{a.gameLoginLabel}</th><th>{a.originLabel}</th><th>{a.battlePassLevelLabel}</th><th>{a.battlePassTrackLabel}</th><th>{a.itemIdLabel}</th><th>{a.quantityLabel}</th><th>{a.statusLabel}</th><th>{a.attemptsLabel}</th><th>{a.lastErrorLabel}</th><th>{a.createdAtLabel}</th><th>{a.deliveredAtLabel}</th></tr></thead><tbody>
        {data.deliveries.map((delivery) => <tr key={delivery.id}><td className="font-mono text-xs" title={delivery.id}>{delivery.id.slice(0, 8)}...</td><td><strong>{delivery.userName}</strong><small className="admin-cell-secondary">{delivery.userEmail}</small></td><td className="font-mono text-xs">{delivery.gameLogin ?? a.noDataLabel}</td><td>{origin(delivery.source)}</td><td>{delivery.battlePassLevel ?? a.noDataLabel}</td><td>{delivery.battlePassTrack === 'FREE' ? a.battlePassFreeTrack : delivery.battlePassTrack === 'PREMIUM' ? a.battlePassPremiumTrack : a.noDataLabel}</td><td>{delivery.itemId ?? a.noDataLabel}</td><td>{delivery.quantity ?? a.noDataLabel}</td><td><AdminStatusBadge value={delivery.status} /></td><td>{delivery.attempts}</td><td className="admin-error-cell" title={delivery.lastError ?? undefined}>{delivery.lastError ?? a.noDataLabel}</td><td>{date(delivery.createdAt)}</td><td>{date(delivery.deliveredAt)}</td></tr>)}
      </tbody></table></AdminTableShell>
      <AdminPagination nextLabel={a.nextPage} onPageChange={(page) => setQuery({ ...query, page })} pageLabel={a.pageOf} pagination={data.pagination} previousLabel={a.previousPage} />
    </> : null}
  </main></AdminLayout>
}
