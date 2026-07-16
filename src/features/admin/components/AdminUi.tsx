import type { ReactNode } from 'react'
import { RoyalIcon, type RoyalIconName } from '../../../components/icons'
import type { AdminPagination as Pagination } from '../types/adminTypes'

export function AdminPageHeader({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: string; subtitle: string; actions?: ReactNode }) {
  return <header className="admin-page-header"><div><p>{eyebrow}</p><h1>{title}</h1><span>{subtitle}</span></div>{actions}</header>
}

export function AdminMetricCard({ label, value, icon, tone = 'default' }: { label: string; value: ReactNode; icon: RoyalIconName; tone?: 'default' | 'warning' | 'danger' }) {
  return <article className={`admin-metric admin-metric--${tone}`}><div><span>{label}</span><strong>{value}</strong></div><RoyalIcon name={icon} size="lg" /></article>
}

export function AdminStatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase()
  const tone = ['paid', 'fulfilled', 'delivered', 'active', 'success'].includes(normalized) ? 'paid' : ['failed', 'cancelled', 'suspended', 'deleted', 'false'].includes(normalized) ? 'error' : 'pending'
  return <span className={`admin-badge admin-badge--${tone}`}>{value}</span>
}

export function AdminFilterBar({ children, onSubmit, onClear, submitLabel, clearLabel }: { children: ReactNode; onSubmit: () => void; onClear: () => void; submitLabel: string; clearLabel: string }) {
  return <form className="admin-filter-bar" onSubmit={(event) => { event.preventDefault(); onSubmit() }}><div className="admin-filter-fields">{children}</div><div className="admin-filter-actions"><button className="admin-button admin-button--primary" type="submit">{submitLabel}</button><button className="admin-button" onClick={onClear} type="button">{clearLabel}</button></div></form>
}

export function AdminField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="admin-field"><span>{label}</span>{children}</label>
}

export function AdminDataState({ isLoading, error, isEmpty, loadingLabel, emptyLabel, retryLabel, onRetry }: { isLoading: boolean; error?: string; isEmpty?: boolean; loadingLabel: string; emptyLabel: string; retryLabel: string; onRetry: () => void }) {
  if (isLoading) return <div className="panel-state" role="status"><RoyalIcon name="loading" />{loadingLabel}</div>
  if (error) return <div className="panel-state panel-state-error" role="alert"><span>{error}</span><button className="admin-button" onClick={onRetry} type="button">{retryLabel}</button></div>
  if (isEmpty) return <div className="panel-state"><RoyalIcon name="info" />{emptyLabel}</div>
  return null
}

export function AdminPagination({ pagination, previousLabel, nextLabel, pageLabel, onPageChange }: { pagination: Pagination; previousLabel: string; nextLabel: string; pageLabel: string; onPageChange: (page: number) => void }) {
  return <nav className="admin-pagination" aria-label={pageLabel}><span>{pageLabel.replace('{page}', String(pagination.page)).replace('{total}', String(pagination.totalPages))} · {pagination.total}</span><div><button aria-label={previousLabel} className="admin-icon-button" disabled={pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)} type="button"><RoyalIcon name="arrowLeft" /></button><button aria-label={nextLabel} className="admin-icon-button" disabled={pagination.page >= pagination.totalPages} onClick={() => onPageChange(pagination.page + 1)} type="button"><RoyalIcon name="arrowRight" /></button></div></nav>
}

export function AdminDetailDrawer({ title, closeLabel, children, onClose }: { title: string; closeLabel: string; children: ReactNode; onClose: () => void }) {
  return <div className="admin-drawer-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose() }} role="presentation"><aside aria-label={title} className="admin-detail-drawer"><header><h2>{title}</h2><button aria-label={closeLabel} className="admin-icon-button" onClick={onClose} type="button"><RoyalIcon name="close" /></button></header><div>{children}</div></aside></div>
}

export function AdminTableShell({ children }: { children: ReactNode }) {
  return <div className="admin-table-shell"><div className="admin-table-scroll">{children}</div></div>
}
