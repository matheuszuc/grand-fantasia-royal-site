import { useCallback, useState } from 'react'
import { useTranslation } from '../i18n'
import { AdminDataState, AdminDetailDrawer, AdminField, AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import { useAdminQuery } from '../features/admin/hooks/useAdminQuery'
import { adminApi } from '../features/admin/services/adminApi'
import type { AdminListQuery, AdminUser } from '../features/admin/types/adminTypes'
import AdminLayout from '../layouts/AdminLayout'

const initialFilters = { search: '', status: '', role: '', emailVerified: '', discordLinked: '', gameLinked: '' }

export default function AdminUsers() {
  const { t, lang } = useTranslation(); const a = t.admin
  const [draft, setDraft] = useState(initialFilters)
  const [query, setQuery] = useState<AdminListQuery>({ page: 1, pageSize: 20 })
  const [selected, setSelected] = useState<AdminUser>()
  const load = useCallback(() => adminApi.getUsers(query), [query])
  const { data, error, isLoading, retry } = useAdminQuery(load, [load])
  const date = (value: string | null) => value ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : a.noDataLabel
  const apply = () => setQuery({ page: 1, pageSize: 20, ...draft })
  const clear = () => { setDraft(initialFilters); setQuery({ page: 1, pageSize: 20 }) }
  const booleanOptions = <><option value="">{a.allLabel}</option><option value="true">{a.yesLabel}</option><option value="false">{a.noLabel}</option></>

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader eyebrow={a.usersKicker} title={a.usersTitle} subtitle={a.usersSubtitle} />
    <AdminFilterBar clearLabel={a.clearFilters} onClear={clear} onSubmit={apply} submitLabel={a.applyFilters}>
      <AdminField label={a.searchLabel}><input onChange={(e) => setDraft({ ...draft, search: e.target.value })} placeholder={a.userSearchPlaceholder} value={draft.search} /></AdminField>
      <AdminField label={a.statusUserLabel}><input onChange={(e) => setDraft({ ...draft, status: e.target.value })} value={draft.status} /></AdminField>
      <AdminField label={a.roleUserLabel}><select onChange={(e) => setDraft({ ...draft, role: e.target.value })} value={draft.role}><option value="">{a.allLabel}</option><option value="USER">USER</option><option value="ADMIN">ADMIN</option></select></AdminField>
      <AdminField label={a.emailVerifiedLabel}><select onChange={(e) => setDraft({ ...draft, emailVerified: e.target.value })} value={draft.emailVerified}>{booleanOptions}</select></AdminField>
      <AdminField label={a.discordLinkedLabel}><select onChange={(e) => setDraft({ ...draft, discordLinked: e.target.value })} value={draft.discordLinked}>{booleanOptions}</select></AdminField>
      <AdminField label={a.gameLinkedLabel}><select onChange={(e) => setDraft({ ...draft, gameLinked: e.target.value })} value={draft.gameLinked}>{booleanOptions}</select></AdminField>
    </AdminFilterBar>
    <AdminDataState emptyLabel={a.usersEmpty} error={error} isEmpty={!data?.users.length} isLoading={isLoading} loadingLabel={a.usersLoading} onRetry={retry} retryLabel={a.retry} />
    {data?.users.length ? <><AdminTableShell><table className="admin-table admin-table--interactive"><thead><tr><th>{a.nameLabel}</th><th>{a.emailLabel}</th><th>{a.statusUserLabel}</th><th>{a.roleUserLabel}</th><th>{a.emailVerifiedLabel}</th><th>{a.discordLinkedLabel}</th><th>{a.gameLoginLabel}</th><th>{a.createdAtLabel}</th><th>{a.lastLoginLabel}</th></tr></thead><tbody>{data.users.map((user) => <tr key={user.id} onClick={() => setSelected(user)} tabIndex={0}><td className="font-medium text-white">{user.name}</td><td>{user.email}</td><td><AdminStatusBadge value={user.status} /></td><td><AdminStatusBadge value={user.role} /></td><td>{user.emailVerified ? a.yesLabel : a.noLabel}</td><td>{user.discordLinked ? a.yesLabel : a.noLabel}</td><td className="font-mono text-xs">{user.gameAccount?.gameLogin ?? a.noDataLabel}</td><td>{date(user.createdAt)}</td><td>{date(user.lastLoginAt)}</td></tr>)}</tbody></table></AdminTableShell><AdminPagination nextLabel={a.nextPage} onPageChange={(page) => setQuery({ ...query, page })} pageLabel={a.pageOf} pagination={data.pagination} previousLabel={a.previousPage} /></> : null}
    {selected && <AdminDetailDrawer closeLabel={a.closeLabel} onClose={() => setSelected(undefined)} title={selected.name}><dl className="admin-detail-list"><div><dt>{a.emailLabel}</dt><dd>{selected.email}</dd></div><div><dt>{a.statusUserLabel}</dt><dd>{selected.status}</dd></div><div><dt>{a.roleUserLabel}</dt><dd>{selected.role}</dd></div><div><dt>{a.emailVerifiedLabel}</dt><dd>{selected.emailVerified ? a.yesLabel : a.noLabel}</dd></div><div><dt>{a.discordLinkedLabel}</dt><dd>{selected.discordUsername ?? (selected.discordLinked ? a.yesLabel : a.noLabel)}</dd></div><div><dt>{a.gameLoginLabel}</dt><dd>{selected.gameAccount?.gameLogin ?? a.noDataLabel}</dd></div><div><dt>{a.createdAtLabel}</dt><dd>{date(selected.createdAt)}</dd></div><div><dt>{a.lastLoginLabel}</dt><dd>{date(selected.lastLoginAt)}</dd></div></dl></AdminDetailDrawer>}
  </main></AdminLayout>
}
