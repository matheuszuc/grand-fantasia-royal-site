import { useEffect, useState } from 'react'
import PublicLayout from '../components/layout/PublicLayout'
import { ContextBackLink } from '../components/navigation'
import { useTranslation } from '../i18n'
import PlayerAvatar from '../features/profile/components/PlayerAvatar'
import { getMonthlyMvpRanking, getRankingRecords, type RankingEntry, type RecordCategory, type RecordEntry } from '../services/rankingApi'

const RECORD_ICONS: Record<RecordCategory, string> = { kill: '⚔', damage: '✦', altar_damage: '◆', cure: '✚', score: '★' }

export default function HallDaFama() {
  const { t, formatAmount } = useTranslation()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [entries, setEntries] = useState<RankingEntry[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [records, setRecords] = useState<RecordEntry[] | null>(null)

  // Debounce de 300ms: evita disparar uma requisicao a cada tecla digitada.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  // Recordes nao dependem da busca: carregados uma vez por visita.
  useEffect(() => {
    let active = true
    getRankingRecords()
      .then((result) => { if (active) setRecords(result) })
      .catch(() => { if (active) setRecords([]) })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    setIsLoading(true)

    getMonthlyMvpRanking(debouncedSearch)
      .then((result) => {
        if (!active) return
        setEntries(result.ranking)
      })
      .catch(() => {
        if (!active) return
        setEntries([])
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [debouncedSearch])

  const tr = t.hallOfFame
  const podiumEntries = [2, 1, 3].map((position) => ({ position, entry: entries.find((entry) => entry.position === position) }))
  const ascensionEntries = Array.from({ length: 9 }, (_, index) => ({
    position: index + 4,
    entry: entries.find((entry) => entry.position === index + 4),
  }))

  const renderRankingRow = (position: number, entry: RankingEntry | undefined, variant: 'royal' | 'ascension') => (
    <article key={position} className={`hall-ranking-row hall-ranking-row-${variant}${entry ? '' : ' is-vacant'}`}>
      <span className="hall-ranking-position">#{position}</span>
      {entry ? <>
        <div className="hall-ranking-player"><PlayerAvatar avatarKey={entry.avatarKey} name={entry.playerName} size="sm" /><div><strong>{entry.playerName}</strong><span>{entry.className}</span></div></div>
        <dl className="hall-ranking-stats">
          <div><dt>{tr.colPoints}</dt><dd>{formatAmount(entry.points)}</dd></div>
          <div><dt>{tr.mvpLabel}</dt><dd>{formatAmount(entry.mvpCount)}</dd></div>
          <div><dt>{tr.colWins}</dt><dd>{formatAmount(entry.winCount)}</dd></div>
          <div><dt>{tr.colLosses}</dt><dd>{formatAmount(entry.loseCount)}</dd></div>
        </dl>
      </> : <span className="hall-ranking-vacant">{tr.vacantPosition}</span>}
    </article>
  )

  return (
    <PublicLayout>
      <main className="hall-page">
        <section className="hall-hero">
          <ContextBackLink />
          <p className="legal-kicker">{tr.kicker}</p>
          <h1>{tr.title}</h1>

          <div className="hall-search">
            <label className="hall-search-label" htmlFor="hall-search">
              {tr.searchLabel}
            </label>
            <input
              id="hall-search"
              className="hall-search-input"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tr.searchPlaceholder}
              autoComplete="off"
            />
          </div>
        </section>

        <section className="hall-content" aria-live="polite">
          {isLoading ? (
            <p className="hall-status">{tr.loading}</p>
          ) : (
            <div className="hall-rankings">
              <header className="hall-royal-header">
                <h2 id="ranking-royal-title">{tr.royalTitle}</h2>
                <p>{tr.royalSubtitle}</p>
              </header>
              <section className="hall-podium" aria-labelledby="ranking-royal-title">
                {podiumEntries.map(({ position, entry }) => (
                  <article className={`hall-podium-card hall-podium-${position}${entry ? '' : ' is-vacant'}`} key={position}>
                    {position === 1 && <span className="hall-podium-crown" aria-hidden="true">♛</span>}
                    <PlayerAvatar avatarKey={entry?.avatarKey} name={entry?.playerName ?? '?'} size={position === 1 ? 'xl' : 'lg'} />
                    <strong>{position}º · {entry?.playerName ?? tr.vacantPosition}</strong>
                    {entry && <>
                      <span>{entry.className}</span>
                      <dl>
                        <div><dt>{tr.colPoints}</dt><dd>{formatAmount(entry.points)}</dd></div>
                        <div><dt>{tr.colWins}</dt><dd>{formatAmount(entry.winCount)}</dd></div>
                        <div><dt>{tr.mvpLabel}</dt><dd>{formatAmount(entry.mvpCount)}</dd></div>
                      </dl>
                    </>}
                  </article>
                ))}
              </section>

              <section className="hall-ranking-section hall-ranking-ascension" aria-labelledby="ranking-ascension-title">
                <header className="hall-ranking-header">
                  <span className="hall-ranking-crown hall-ranking-ascent" aria-hidden="true">↑</span>
                  <div><p className="hall-ranking-kicker">4–12</p><h2 id="ranking-ascension-title">{tr.ascensionTitle}</h2><p>{tr.ascensionSubtitle}</p></div>
                </header>
                <div className="hall-ranking-list">{ascensionEntries.map(({ position, entry }) => renderRankingRow(position, entry, 'ascension'))}</div>
              </section>
            </div>
          )}
        </section>

        {records && records.length > 0 && (
          <section className="hall-records" aria-labelledby="hall-records-title">
            <header className="hall-royal-header">
              <h2 id="hall-records-title">{tr.recordsTitle}</h2>
              <p>{tr.recordsSubtitle}</p>
            </header>
            <div className="hall-records-grid">
              {records.map(({ category, holder }) => (
                <article key={category} className={`hall-record-card${holder ? '' : ' is-vacant'}`}>
                  <span className="hall-record-icon" aria-hidden="true">{RECORD_ICONS[category]}</span>
                  <h3>{tr.recordCategories[category]}</h3>
                  {holder ? <>
                    <strong className="hall-record-value">{formatAmount(holder.value)}</strong>
                    <span className="hall-record-player">{holder.playerName}</span>
                    <span className="hall-record-class">{holder.className}</span>
                  </> : <span className="hall-record-none">{tr.recordsNone}</span>}
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </PublicLayout>
  )
}
