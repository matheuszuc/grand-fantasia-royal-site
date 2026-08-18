import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Header from '../components/layout/Header'
import { ContextBackLink } from '../components/navigation'
import CodexItemIcon from '../features/codex/components/CodexItemIcon'
import { listCodexItems } from '../features/codex/services/codexApi'
import {
  CODEX_CATEGORIES,
  getItemTypeLabel,
  getRarity,
  getRarityColor,
  stripFlavorPrefix,
} from '../features/codex/metadata/codexCategories'
import type { CodexItemSummary } from '../features/codex/types/codexTypes'
import styles from './WikiRoyal.module.css'

const PAGE_SIZE = 60

function ItemTooltip({ item }: { item: CodexItemSummary }) {
  const rarity = getRarity(item.itemQuality)
  const typeLabel = item.itemTypeLabel ?? getItemTypeLabel(item.itemType)
  const flavor = stripFlavorPrefix(item.description)

  return (
    <div className={styles.tooltip} role="tooltip">
      <strong className={styles.tooltipName} style={{ color: getRarityColor(item.itemQuality) }}>
        {item.name}
      </strong>
      <div className={styles.tooltipMeta}>
        {rarity && <span style={{ color: rarity.color }}>{rarity.label}</span>}
        {typeLabel && <span>{typeLabel}</span>}
        {item.restrictLevel !== null && <span>Nível {item.restrictLevel}</span>}
      </div>
      {flavor && <p className={styles.tooltipFlavor}>{flavor}</p>}
    </div>
  )
}

function SkeletonGrid() {
  return (
    <div className={styles.grid} aria-hidden="true">
      {Array.from({ length: PAGE_SIZE }).map((_, index) => (
        <div className={styles.skeletonCard} key={index}>
          <span />
          <strong />
          <em />
        </div>
      ))}
    </div>
  )
}

export default function WikiRoyal() {
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [errorMessage, setErrorMessage] = useState<string>()
  const [isLoading, setIsLoading] = useState(true)
  const [items, setItems] = useState<CodexItemSummary[]>([])
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('all')
  const [total, setTotal] = useState(0)

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
    }, 300)

    return () => window.clearTimeout(timeoutId)
  }, [search])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, categoryId])

  useEffect(() => {
    let isMounted = true

    async function loadItems() {
      setIsLoading(true)
      setErrorMessage(undefined)

      const category = CODEX_CATEGORIES.find((entry) => entry.id === categoryId)
      // The category groups map to one or more raw ItemTypes; the backend filters
      // all of them server-side (IN clause), keeping counts and pagination correct.
      const itemTypes = category && category.itemTypes.length > 0 ? category.itemTypes : undefined

      try {
        const result = await listCodexItems({
          limit: PAGE_SIZE,
          page,
          search: debouncedSearch,
          // No source filter in the UI: omitting `source` searches both
          // sources (item + itemmall) together.
          itemTypes,
        })

        if (!isMounted) return

        setItems(result.items)
        setPages(result.pages)
        setTotal(result.total)
      } catch {
        if (!isMounted) return

        setItems([])
        setPages(1)
        setTotal(0)
        setErrorMessage('Não foi possível carregar a Wiki Royal. Tente novamente.')
      } finally {
        if (isMounted) {
          setIsLoading(false)
        }
      }
    }

    loadItems()

    return () => {
      isMounted = false
    }
  }, [debouncedSearch, page, categoryId])

  const emptyMessage = debouncedSearch
    ? `Nenhum item encontrado para "${debouncedSearch}"`
    : 'Nenhum item encontrado.'

  return (
    <>
      <Header />
      <main className={styles.page}>
      <section className={styles.header} aria-labelledby="wiki-title">
        <ContextBackLink className={styles.backLink} />
        <p>Wiki Royal</p>
        <h1 id="wiki-title">Wiki Royal</h1>
        <span>Explore todos os itens do GF Royal Wiki.</span>
      </section>

      <section className={styles.filters} aria-label="Filtros da Wiki Royal">
        <label className={styles.searchField}>
          <span>Buscar</span>
          <input
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por nome ou ID..."
            type="search"
            value={search}
          />
        </label>

        <label className={styles.categoryField}>
          <span>Categoria</span>
          <select
            className={styles.categorySelect}
            onChange={(event) => setCategoryId(event.target.value)}
            value={categoryId}
          >
            {CODEX_CATEGORIES.map((category) => (
              <option key={category.id} value={category.id}>
                {category.label}
              </option>
            ))}
          </select>
        </label>
      </section>

      {errorMessage && <section className={styles.state}>{errorMessage}</section>}

      {!errorMessage && isLoading && <SkeletonGrid />}

      {!errorMessage && !isLoading && items.length === 0 && (
        <section className={styles.state}>{emptyMessage}</section>
      )}

      {!errorMessage && !isLoading && items.length > 0 && (
        <>
          <section className={styles.grid} aria-label="Itens da Wiki Royal">
            {items.map((item) => (
              <Link
                className={styles.itemCard}
                key={`${item.source}-${item.id}`}
                to={`/wiki/${item.id}`}
              >
                <CodexItemIcon
                  className={styles.itemIcon}
                  fallbackClassName={styles.iconFallback}
                  iconName={item.iconName}
                  id={item.id}
                  name={item.name}
                />
                <strong style={{ color: getRarityColor(item.itemQuality) }} title={item.name}>
                  {item.name}
                </strong>
                <div className={styles.itemMeta}>
                  <span>#{item.id}</span>
                  {item.source === 'itemmall' && <em>Mall</em>}
                </div>
                <ItemTooltip item={item} />
              </Link>
            ))}
          </section>

          <nav className={styles.pagination} aria-label={'Paginação da Wiki Royal'}>
            <button disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button">
              {'← Anterior'}
            </button>
            <span>{`Página ${page} de ${pages} · ${total.toLocaleString('pt-BR')} itens`}</span>
            <button disabled={page >= pages} onClick={() => setPage((current) => Math.min(pages, current + 1))} type="button">
              {'Próxima →'}
            </button>
          </nav>
        </>
      )}
      </main>
    </>
  )
}
