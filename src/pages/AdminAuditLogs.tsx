import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from '../i18n'
import { AdminDataState, AdminDetailDrawer, AdminField, AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import { useAdminQuery } from '../features/admin/hooks/useAdminQuery'
import { adminApi } from '../features/admin/services/adminApi'
import type { AdminAuditLog, AdminListQuery } from '../features/admin/types/adminTypes'
import AdminLayout from '../layouts/AdminLayout'

const initialFilters = { action: '', actor: '', success: '', targetType: '', dateFrom: '', dateTo: '' }

function safeJson(value: unknown) {
  try { return JSON.stringify(value, null, 2) } catch { return '' }
}

export default function AdminAuditLogs() {
  const { t, lang } = useTranslation(); const a = t.admin
  const [draft, setDraft] = useState(initialFilters)
  const [query, setQuery] = useState<AdminListQuery>({ page: 1, pageSize: 20 })
  const [selected, setSelected] = useState<AdminAuditLog>()
  const load = useCallback(() => adminApi.getAuditLogs(query), [query])
  const { data, error, isLoading, retry } = useAdminQuery(load, [load])
  const formatter = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'medium' }), [lang])
  const apply = () => setQuery({ page: 1, pageSize: 20, ...draft })
  const clear = () => { setDraft(initialFilters); setQuery({ page: 1, pageSize: 20 }) }

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader eyebrow={a.auditKicker} title={a.auditTitle} subtitle={a.auditSubtitle} />
    <AdminFilterBar clearLabel={a.clearFilters} onClear={clear} onSubmit={apply} submitLabel={a.applyFilters}>
      <AdminField label={a.eventTypeLabel}><input onChange={(e) => setDraft({ ...draft, action: e.target.value })} value={draft.action} /></AdminField>
      <AdminField label={a.actorLabel}><input onChange={(e) => setDraft({ ...draft, actor: e.target.value })} value={draft.actor} /></AdminField>
      <AdminField label={a.successLabel}><select onChange={(e) => setDraft({ ...draft, success: e.target.value })} value={draft.success}><option value="">{a.allLabel}</option><option value="true">{a.yesLabel}</option><option value="false">{a.noLabel}</option></select></AdminField>
      <AdminField label={a.targetLabel}><input onChange={(e) => setDraft({ ...draft, targetType: e.target.value })} value={draft.targetType} /></AdminField>
      <AdminField label={a.dateFromLabel}><input onChange={(e) => setDraft({ ...draft, dateFrom: e.target.value })} type="date" value={draft.dateFrom} /></AdminField>
      <AdminField label={a.dateToLabel}><input onChange={(e) => setDraft({ ...draft, dateTo: e.target.value })} type="date" value={draft.dateTo} /></AdminField>
    </AdminFilterBar>
    <AdminDataState emptyLabel={a.auditEmpty} error={error} isEmpty={!data?.logs.length} isLoading={isLoading} loadingLabel={a.auditLoading} onRetry={retry} retryLabel={a.retry} />
    {data?.logs.length ? <><AdminTableShell><table className="admin-table admin-table--interactive"><thead><tr><th>{a.createdAtLabel}</th><th>{a.eventTypeLabel}</th><th>{a.actorLabel}</th><th>{a.targetLabel}</th><th>{a.successLabel}</th><th>{a.ipLabel}</th><th>{a.reasonLabel}</th></tr></thead><tbody>{data.logs.map((log) => <tr key={log.id} onClick={() => setSelected(log)} tabIndex={0}><td>{formatter.format(new Date(log.createdAt))}</td><td className="font-mono text-xs">{log.eventType}</td><td>{log.actorType}{log.actorId ? <small className="admin-cell-secondary">{log.actorId.slice(0, 8)}…</small> : null}</td><td>{log.entityType}{log.entityId ? <small className="admin-cell-secondary">{log.entityId.slice(0, 8)}…</small> : null}</td><td><AdminStatusBadge value={log.success ? 'success' : 'failed'} /></td><td className="font-mono text-xs">{log.ipAddress ?? a.noDataLabel}</td><td className="admin-error-cell">{log.reason ?? a.noDataLabel}</td></tr>)}</tbody></table></AdminTableShell><AdminPagination nextLabel={a.nextPage} onPageChange={(page) => setQuery({ ...query, page })} pageLabel={a.pageOf} pagination={data.pagination} previousLabel={a.previousPage} /></> : null}
    {selected && <AdminDetailDrawer closeLabel={a.closeLabel} onClose={() => setSelected(undefined)} title={selected.eventType}><dl className="admin-detail-list"><div><dt>{a.createdAtLabel}</dt><dd>{formatter.format(new Date(selected.createdAt))}</dd></div><div><dt>{a.actorLabel}</dt><dd>{selected.actorType}</dd></div><div><dt>{a.targetLabel}</dt><dd>{selected.entityType}</dd></div><div><dt>{a.successLabel}</dt><dd>{selected.success ? a.yesLabel : a.noLabel}</dd></div><div><dt>{a.reasonLabel}</dt><dd>{selected.reason ?? a.noDataLabel}</dd></div><div><dt>{a.ipLabel}</dt><dd>{selected.ipAddress ?? a.noDataLabel}</dd></div></dl>{selected.metadata !== null && <section className="admin-json-detail"><h3>{a.detailsLabel}</h3><pre>{safeJson(selected.metadata)}</pre></section>}</AdminDetailDrawer>}
  </main></AdminLayout>
}
