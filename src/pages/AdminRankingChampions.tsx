import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from '../i18n'
import { AdminDataState, AdminField, AdminFilterBar, AdminPageHeader, AdminStatusBadge, AdminTableShell } from '../features/admin/components/AdminUi'
import { useAdminQuery } from '../features/admin/hooks/useAdminQuery'
import { adminApi } from '../features/admin/services/adminApi'
import AdminLayout from '../layouts/AdminLayout'

function previousMonthPeriod() { const now = new Date(); const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1); return { month: previous.getMonth() + 1, year: previous.getFullYear() } }

export default function AdminRankingChampions() {
  const { t, lang } = useTranslation(); const a = t.admin
  const initial = previousMonthPeriod()
  const [draft, setDraft] = useState(initial)
  const [period, setPeriod] = useState(initial)
  const load = useCallback(() => adminApi.getChampions(period.month, period.year), [period])
  const { data, error, isLoading, retry } = useAdminQuery(load, [load])
  const months = useMemo(() => Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(2020, month, 1))), [lang])
  const years = useMemo(() => Array.from({ length: 8 }, (_, index) => new Date().getFullYear() - index), [])

  return <AdminLayout><main className="panel-main admin-main">
    <AdminPageHeader eyebrow={a.championsKicker} title={a.championsTitle} subtitle={a.championsSubtitle} />
    <AdminFilterBar clearLabel={a.previousMonthLabel} onClear={() => { const value = previousMonthPeriod(); setDraft(value); setPeriod(value) }} onSubmit={() => setPeriod(draft)} submitLabel={a.championViewButton}>
      <AdminField label={a.championMonthLabel}><select onChange={(e) => setDraft({ ...draft, month: Number(e.target.value) })} value={draft.month}>{months.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></AdminField>
      <AdminField label={a.championYearLabel}><select onChange={(e) => setDraft({ ...draft, year: Number(e.target.value) })} value={draft.year}>{years.map((year) => <option key={year}>{year}</option>)}</select></AdminField>
    </AdminFilterBar>
    <AdminDataState emptyLabel={a.championsEmpty} error={error} isEmpty={!data?.champions.length} isLoading={isLoading} loadingLabel={a.championsLoading} onRetry={retry} retryLabel={a.retry} />
    {data?.champions.length ? <AdminTableShell><table className="admin-table"><thead><tr><th>{a.championPositionLabel}</th><th>{a.championPlayerLabel}</th><th>{a.championClassLabel}</th><th>{a.championWinsLabel}</th><th>{a.championLossesLabel}</th><th>{a.championMvpsLabel}</th><th>{a.championPointsLabel}</th><th>{a.championPeriodLabel}</th></tr></thead><tbody>{data.champions.map((champion) => <tr key={`${champion.position}-${champion.playerName}`}><td><AdminStatusBadge value={`#${champion.position}`} /></td><td className="font-medium text-white">{champion.playerName}</td><td>{champion.className}</td><td>{champion.winCount}</td><td>{champion.loseCount}</td><td>{champion.mvpCount}</td><td className="font-bold text-amber-200">{champion.points}</td><td>{String(champion.championMonth).padStart(2, '0')}/{champion.championYear}</td></tr>)}</tbody></table></AdminTableShell> : null}
  </main></AdminLayout>
}
