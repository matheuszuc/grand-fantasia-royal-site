import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { searchAlchemyItems, saveTextFile } from '../features/alchemy/alchemyApi'
import {
  ALCHEMY_TOTAL_SLOTS,
  buildAlchemyFileName,
  buildAlchemyTxt,
  clearRound,
  clearSlot,
  countFilled,
  getBrowserStorage,
  loadDraft,
  parseQuantity,
  placeItem,
  saveDraft,
  setQuantity,
  type AlchemyItem,
  type SlotPosition,
} from '../features/alchemy/alchemyGrid'
import { useTranslation } from '../i18n'
import AuthenticatedLayout from '../layouts/AuthenticatedLayout'
import styles from './UserAlchemy.module.css'

const DRAG_TYPE = 'application/x-gfr-alchemy-item'
const SEARCH_DEBOUNCE_MS = 300

const samePosition = (a: SlotPosition | null, b: SlotPosition) => !!a && a.round === b.round && a.slot === b.slot

function ItemIcon({ item }: { item: AlchemyItem }) {
  const [failed, setFailed] = useState(false)
  if (!item.iconUrl || failed) return <span className={styles.iconFallback} aria-hidden="true">?</span>
  return <img alt="" className={styles.icon} draggable={false} loading="lazy" onError={() => setFailed(true)} src={item.iconUrl} />
}

export default function UserAlchemy() {
  const { t } = useTranslation()
  const copy = t.alchemy
  const [grid, setGrid] = useState(() => loadDraft(getBrowserStorage()))
  const [draftOk, setDraftOk] = useState(true)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<AlchemyItem[]>([])
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle')
  const [selectedItem, setSelectedItem] = useState<AlchemyItem | null>(null)
  const [activeSlot, setActiveSlot] = useState<SlotPosition | null>(null)
  const [replaceTarget, setReplaceTarget] = useState<SlotPosition | null>(null)
  const [quantityText, setQuantityText] = useState('1')
  const [showMissing, setShowMissing] = useState(false)
  const [status, setStatus] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const quantityRef = useRef<HTMLInputElement>(null)

  const filled = countFilled(grid)
  const missing = ALCHEMY_TOTAL_SLOTS - filled
  const activeEntry = activeSlot ? grid[activeSlot.round][activeSlot.slot] : null

  useEffect(() => {
    setDraftOk(saveDraft(getBrowserStorage(), grid))
  }, [grid])

  useEffect(() => {
    if (missing === 0) setShowMissing(false)
  }, [missing])

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setResults([])
      setSearchState('idle')
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setSearchState('loading')
      try {
        setResults(await searchAlchemyItems(term, controller.signal))
        setSearchState('done')
      } catch {
        if (!controller.signal.aborted) setSearchState('error')
      }
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  function openEditor(position: SlotPosition, quantity: number) {
    setActiveSlot(position)
    setQuantityText(String(quantity))
    window.setTimeout(() => quantityRef.current?.focus(), 0)
  }

  function place(position: SlotPosition, item: AlchemyItem) {
    const next = placeItem(grid, position, item)
    setGrid(next)
    setSelectedItem(null)
    setReplaceTarget(null)
    setStatus(undefined)
    openEditor(position, next[position.round][position.slot]?.quantity ?? 1)
  }

  function handleResultClick(item: AlchemyItem) {
    if (replaceTarget) return place(replaceTarget, item)
    setSelectedItem((current) => (current?.id === item.id ? null : item))
  }

  function handleSlotClick(position: SlotPosition) {
    if (selectedItem) return place(position, selectedItem)
    const entry = grid[position.round][position.slot]
    if (entry) openEditor(position, entry.quantity)
    else {
      setActiveSlot(position)
      setReplaceTarget(position)
      searchRef.current?.focus()
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, item: AlchemyItem) {
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item))
    event.dataTransfer.effectAllowed = 'copy'
  }

  function handleDrop(event: DragEvent<HTMLElement>, position: SlotPosition) {
    event.preventDefault()
    try {
      const item = JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as AlchemyItem
      if (Number.isSafeInteger(item?.id) && typeof item.name === 'string') place(position, item)
    } catch {
      // Arraste de outra origem: ignora.
    }
  }

  function handleQuantityChange(value: string) {
    setQuantityText(value)
    const parsed = parseQuantity(value)
    if (activeSlot && parsed !== null) setGrid((current) => setQuantity(current, activeSlot, parsed))
  }

  function handleClearAll() {
    if (!window.confirm(copy.clearAllConfirm)) return
    setGrid(loadDraft(null))
    setActiveSlot(null)
    setReplaceTarget(null)
    setShowMissing(false)
  }

  async function handleSave() {
    setStatus(undefined)
    if (missing > 0) {
      setShowMissing(true)
      setStatus(copy.missing.replace('{n}', String(missing)))
      return
    }
    setIsSaving(true)
    try {
      const now = new Date()
      const content = buildAlchemyTxt(grid, now, { title: copy.txtTitle, date: copy.txtDate, round: copy.txtRound, slot: copy.txtSlot })
      const saved = await saveTextFile(buildAlchemyFileName(now), content)
      setStatus(saved ? copy.saved : copy.saveCancelled)
    } finally {
      setIsSaving(false)
    }
  }

  const quantityInvalid = activeEntry !== null && parseQuantity(quantityText) === null
  const progressLabel = useMemo(
    () => copy.progress.replace('{filled}', String(filled)).replace('{total}', String(ALCHEMY_TOTAL_SLOTS)),
    [copy.progress, filled],
  )

  return (
    <AuthenticatedLayout title={copy.title} subtitle={copy.subtitle}>
      <main className={styles.page}>
        <p className={styles.intro}>{copy.intro}</p>

        <section className={styles.toolbar} aria-live="polite">
          <strong className={styles.progress} data-complete={missing === 0}>{progressLabel}</strong>
          {missing > 0 && showMissing && <span className={styles.missing} role="alert">{copy.missing.replace('{n}', String(missing))}</span>}
          <div className={styles.toolbarActions}>
            <button className={styles.secondaryButton} disabled={filled === 0} onClick={handleClearAll} type="button">{copy.clearAll}</button>
            <button className={styles.primaryButton} disabled={isSaving} onClick={handleSave} type="button">{isSaving ? copy.saving : copy.saveTxt}</button>
          </div>
          {status && !(missing > 0 && showMissing) && <p className={styles.status} role="status">{status}</p>}
          {!draftOk && <p className={styles.warning}>{copy.draftUnavailable}</p>}
        </section>

        <div className={styles.layout}>
          <section className={styles.searchPanel} aria-labelledby="alchemy-search-label">
            <label className={styles.label} htmlFor="alchemy-search" id="alchemy-search-label">{copy.searchLabel}</label>
            <input
              autoComplete="off"
              className={styles.searchInput}
              id="alchemy-search"
              maxLength={60}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={copy.searchPlaceholder}
              ref={searchRef}
              type="search"
              value={query}
            />
            <p className={styles.hint}>{query.trim().length < 2 ? copy.searchHint : copy.pickHint}</p>
            {selectedItem && (
              <div className={styles.selection} role="status">
                <span>{copy.selectedItem.replace('{name}', selectedItem.name)}</span>
                <button className={styles.linkButton} onClick={() => setSelectedItem(null)} type="button">{copy.cancelSelection}</button>
              </div>
            )}
            {searchState === 'loading' && <p className={styles.hint}>{copy.searching}</p>}
            {searchState === 'error' && <p className={styles.warning}>{copy.searchError}</p>}
            {searchState === 'done' && results.length === 0 && <p className={styles.hint}>{copy.searchEmpty}</p>}
            <ul className={styles.results}>
              {results.map((item) => (
                <li key={item.id}>
                  <button
                    aria-pressed={selectedItem?.id === item.id}
                    className={styles.result}
                    draggable
                    onClick={() => handleResultClick(item)}
                    onDragStart={(event) => handleDragStart(event, item)}
                    title={copy.dragHint}
                    type="button"
                  >
                    <span className={styles.resultIcon}><ItemIcon item={item} /></span>
                    <span className={styles.resultText}>
                      <strong>{item.name}</strong>
                      <small>ID {item.id}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.board}>
            {grid.map((round, roundIndex) => (
              <div className={styles.round} key={roundIndex}>
                <div className={styles.roundHeader}>
                  <h3>{copy.round.replace('{n}', String(roundIndex + 1))}</h3>
                  <button className={styles.linkButton} disabled={round.every((slot) => !slot)} onClick={() => setGrid((current) => clearRound(current, roundIndex))} type="button">
                    {copy.clearRound}
                  </button>
                </div>
                <ol className={styles.slots}>
                  {round.map((entry, slotIndex) => {
                    const position = { round: roundIndex, slot: slotIndex }
                    const slotLabel = `${copy.round.replace('{n}', String(roundIndex + 1))}, ${copy.slot.replace('{n}', String(slotIndex + 1))}`
                    return (
                      <li key={slotIndex}>
                        <button
                          aria-label={`${slotLabel}: ${entry ? `${entry.item.name} x${entry.quantity}` : copy.emptySlot}`}
                          className={styles.slot}
                          data-active={samePosition(activeSlot, position)}
                          data-empty={!entry}
                          data-missing={showMissing && !entry}
                          data-testid={`alchemy-slot-${roundIndex + 1}-${slotIndex + 1}`}
                          data-targetable={!!selectedItem || samePosition(replaceTarget, position)}
                          onClick={() => handleSlotClick(position)}
                          onDragOver={(event) => {
                            if (event.dataTransfer.types.includes(DRAG_TYPE)) event.preventDefault()
                          }}
                          onDrop={(event) => handleDrop(event, position)}
                          title={entry ? `${entry.item.id} - ${entry.item.name}` : slotLabel}
                          type="button"
                        >
                          <span className={styles.slotNumber}>{slotIndex + 1}</span>
                          {entry && <ItemIcon item={entry.item} />}
                          {entry && entry.quantity > 1 && <span className={styles.quantity}>x{entry.quantity}</span>}
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </div>
            ))}
          </section>
        </div>

        {activeSlot && activeEntry && (
          <section className={styles.editor} aria-label={copy.quantity}>
            <div className={styles.editorItem}>
              <span className={styles.resultIcon}><ItemIcon item={activeEntry.item} /></span>
              <span className={styles.resultText}>
                <strong>{activeEntry.item.name}</strong>
                <small>
                  ID {activeEntry.item.id} · {copy.round.replace('{n}', String(activeSlot.round + 1))} · {copy.slot.replace('{n}', String(activeSlot.slot + 1))}
                </small>
              </span>
            </div>
            <label className={styles.label} htmlFor="alchemy-quantity">{copy.quantity}</label>
            <input
              aria-invalid={quantityInvalid}
              className={styles.quantityInput}
              id="alchemy-quantity"
              inputMode="numeric"
              maxLength={4}
              onChange={(event) => handleQuantityChange(event.target.value)}
              ref={quantityRef}
              type="text"
              value={quantityText}
            />
            {quantityInvalid && <p className={styles.warning} role="alert">{copy.quantityInvalid}</p>}
            <div className={styles.editorActions}>
              <button className={styles.secondaryButton} onClick={() => { setReplaceTarget(activeSlot); searchRef.current?.focus() }} type="button">{copy.changeItem}</button>
              <button className={styles.secondaryButton} onClick={() => { setGrid((current) => clearSlot(current, activeSlot)); setActiveSlot(null) }} type="button">{copy.clearSlot}</button>
              <button className={styles.linkButton} onClick={() => setActiveSlot(null)} type="button">OK</button>
            </div>
          </section>
        )}
      </main>
    </AuthenticatedLayout>
  )
}
