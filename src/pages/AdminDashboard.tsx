import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from '../i18n'
import { adminApi } from '../features/admin/services/adminApi'
import { useAdminQuery } from '../features/admin/hooks/useAdminQuery'
import { AdminDataState, AdminMetricCard, AdminPageHeader, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import AdminLayout from '../layouts/AdminLayout'
import { formatCurrencyFromCents } from '../data/storePackages'

export default function AdminDashboard() {
  const { t, formatAmount, lang } = useTranslation()
  const a = t.admin
  const load = useCallback(() => adminApi.getSummary(), [])
  const { data, error, isLoading, retry } = useAdminQuery(load, [load])
  const date = (value: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader eyebrow={a.dashboardEyebrow} title={a.dashboardTitle} subtitle={a.dashboardSubtitle} />
    <AdminDataState emptyLabel={a.dashboardEmpty} error={error} isLoading={isLoading} loadingLabel={a.loading} onRetry={retry} retryLabel={a.retry} />
    {data && <>
      <section className="admin-metric-grid" aria-label={a.metricsLabel}>
        <AdminMetricCard icon="users" label={a.totalUsersMetric} value={formatAmount(data.metrics.totalUsers)} />
        <AdminMetricCard icon="success" label={a.activeUsersMetric} value={formatAmount(data.metrics.activeUsers)} />
        <AdminMetricCard icon="mail" label={a.verifiedUsersMetric} value={formatAmount(data.metrics.verifiedUsers)} />
        <AdminMetricCard icon="discord" label={a.discordUsersMetric} value={formatAmount(data.metrics.discordUsers)} />
        <AdminMetricCard icon="receipt" label={a.paidOrdersMetric} value={formatAmount(data.metrics.monthlyPaidOrders)} />
        <AdminMetricCard icon="history" label={a.pendingOrdersMetric} tone={data.metrics.pendingOrders ? 'warning' : 'default'} value={formatAmount(data.metrics.pendingOrders)} />
        <AdminMetricCard icon="store" label={a.monthlyRevenueMetric} value={formatCurrencyFromCents(data.metrics.monthlyRevenueCents, 'BRL')} />
        <AdminMetricCard icon="sparkle" label={a.monthlyRoyalCoinMetric} value={formatAmount(data.metrics.monthlyRoyalCoin)} />
        <AdminMetricCard icon="package" label={a.pendingDeliveriesMetric} tone={data.metrics.pendingDeliveries ? 'warning' : 'default'} value={formatAmount(data.metrics.pendingDeliveries)} />
        <AdminMetricCard icon="warning" label={a.failedDeliveriesMetric} tone={data.metrics.failedDeliveries ? 'danger' : 'default'} value={formatAmount(data.metrics.failedDeliveries)} />
        <AdminMetricCard icon="gift" label={a.dailyClaimsMetric} value={formatAmount(data.metrics.monthlyDailyClaims)} />
      </section>

      {(data.metrics.failedDeliveries > 0 || !data.latestSnapshot) && <section className="admin-alerts" aria-label={a.operationalAlertsTitle}>
        <h2>{a.operationalAlertsTitle}</h2>
        {data.metrics.failedDeliveries > 0 && <Link to="/admin/game-deliveries"><span><strong>{a.failedDeliveriesAlert}</strong><small>{formatAmount(data.metrics.failedDeliveries)}</small></span></Link>}
        {!data.latestSnapshot && <Link to="/admin/champions"><span><strong>{a.missingSnapshotAlert}</strong><small>{a.reviewLabel}</small></span></Link>}
      </section>}

      <section className="admin-dashboard-grid">
        <article className="admin-section"><header><h2>{a.recentOrdersTitle}</h2><Link to="/admin/orders">{a.viewAll}</Link></header><AdminTableShell><table className="admin-table"><thead><tr><th>{a.orderNumberLabel}</th><th>{a.userLabel}</th><th>{a.amountLabel}</th><th>{a.statusLabel}</th></tr></thead><tbody>{data.recentOrders.map((order) => <tr key={order.id}><td className="font-mono text-xs">{order.orderNumber}</td><td>{order.userName}</td><td>{formatCurrencyFromCents(order.amountCents, order.currency)}</td><td><AdminStatusBadge value={order.status} /></td></tr>)}</tbody></table></AdminTableShell></article>
        <article className="admin-section"><header><h2>{a.recentDeliveriesTitle}</h2><Link to="/admin/game-deliveries">{a.viewAll}</Link></header><AdminTableShell><table className="admin-table"><thead><tr><th>{a.userLabel}</th><th>{a.typeLabel}</th><th>{a.gameLoginLabel}</th><th>{a.statusLabel}</th></tr></thead><tbody>{data.recentDeliveries.map((delivery) => <tr key={delivery.id}><td>{delivery.userName}</td><td>{delivery.type}</td><td className="font-mono text-xs">{delivery.gameLogin ?? a.noDataLabel}</td><td><AdminStatusBadge value={delivery.status} /></td></tr>)}</tbody></table></AdminTableShell></article>
        <article className="admin-section"><header><h2>{a.recentAuditTitle}</h2><Link to="/admin/audit-logs">{a.viewAll}</Link></header><ul className="admin-activity-list">{data.recentAuditLogs.map((log) => <li key={log.id}><span><strong>{log.eventType}</strong><small>{date(log.createdAt)}</small></span><AdminStatusBadge value={log.success ? 'success' : 'failed'} /></li>)}</ul></article>
        <article className="admin-section"><header><h2>{a.snapshotStatusTitle}</h2><Link to="/admin/champions">{a.viewHallOfFame}</Link></header>{data.latestSnapshot ? <dl className="admin-detail-list"><div><dt>{a.championPeriodLabel}</dt><dd>{String(data.latestSnapshot.month).padStart(2, '0')}/{data.latestSnapshot.year}</dd></div><div><dt>{a.createdAtLabel}</dt><dd>{date(data.latestSnapshot.createdAt)}</dd></div></dl> : <p className="admin-muted">{a.noSnapshotAvailable}</p>}</article>
      </section>
    </>}
  </main></AdminLayout>
}
