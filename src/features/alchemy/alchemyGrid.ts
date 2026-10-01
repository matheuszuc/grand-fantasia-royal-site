// Logica pura da proposta de Alquimia Magica (sem React), testada em scripts/alchemy-grid.test.mjs.
// O site nao grava nada no servidor: a grade vive no navegador e vira um .txt.

export const ALCHEMY_ROUNDS = 5
export const ALCHEMY_SLOTS_PER_ROUND = 8
export const ALCHEMY_TOTAL_SLOTS = ALCHEMY_ROUNDS * ALCHEMY_SLOTS_PER_ROUND
export const ALCHEMY_MIN_QUANTITY = 1
export const ALCHEMY_MAX_QUANTITY = 9999
export const ALCHEMY_DRAFT_KEY = 'gfroyal:alchemy-draft:v1'

export type AlchemyItem = { id: number; name: string; iconUrl: string | null }
export type AlchemySlot = { item: AlchemyItem; quantity: number } | null
export type AlchemyGrid = AlchemySlot[][]
export type SlotPosition = { round: number; slot: number }

export type AlchemyTxtLabels = {
  title: string
  date: string
  round: string
  slot: string
}

export const DEFAULT_TXT_LABELS: AlchemyTxtLabels = {
  title: 'GF Royal - Alquimia Mágica',
  date: 'Data',
  round: 'Rodada',
  slot: 'Slot',
}

export function createEmptyGrid(): AlchemyGrid {
  return Array.from({ length: ALCHEMY_ROUNDS }, () => Array.from({ length: ALCHEMY_SLOTS_PER_ROUND }, () => null))
}

function isValidPosition({ round, slot }: SlotPosition) {
  return Number.isInteger(round) && Number.isInteger(slot) && round >= 0 && round < ALCHEMY_ROUNDS && slot >= 0 && slot < ALCHEMY_SLOTS_PER_ROUND
}

function updateSlot(grid: AlchemyGrid, position: SlotPosition, next: AlchemySlot): AlchemyGrid {
  if (!isValidPosition(position)) return grid
  return grid.map((round, roundIndex) =>
    roundIndex === position.round ? round.map((slot, slotIndex) => (slotIndex === position.slot ? next : slot)) : round,
  )
}

export function isValidQuantity(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= ALCHEMY_MIN_QUANTITY && value <= ALCHEMY_MAX_QUANTITY
}

// Converte o texto digitado; retorna null quando invalido (vazio, decimal, fora de 1-9999).
export function parseQuantity(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d{1,4}$/.test(trimmed)) return null
  const value = Number.parseInt(trimmed, 10)
  return isValidQuantity(value) ? value : null
}

// Colocar ou trocar o item. Trocar mantem a quantidade ja definida; slot novo comeca em 1.
export function placeItem(grid: AlchemyGrid, position: SlotPosition, item: AlchemyItem): AlchemyGrid {
  const current = grid[position.round]?.[position.slot]
  const clean: AlchemyItem = { id: item.id, name: item.name, iconUrl: item.iconUrl ?? null }
  return updateSlot(grid, position, { item: clean, quantity: current?.quantity ?? ALCHEMY_MIN_QUANTITY })
}

export function setQuantity(grid: AlchemyGrid, position: SlotPosition, quantity: number): AlchemyGrid {
  const current = grid[position.round]?.[position.slot]
  if (!current || !isValidQuantity(quantity)) return grid
  return updateSlot(grid, position, { ...current, quantity })
}

export function clearSlot(grid: AlchemyGrid, position: SlotPosition): AlchemyGrid {
  return updateSlot(grid, position, null)
}

export function clearRound(grid: AlchemyGrid, round: number): AlchemyGrid {
  return grid.map((slots, index) => (index === round ? slots.map(() => null) : slots))
}

export function countFilled(grid: AlchemyGrid): number {
  return grid.reduce((total, round) => total + round.filter(Boolean).length, 0)
}

export function getEmptyPositions(grid: AlchemyGrid): SlotPosition[] {
  const empty: SlotPosition[] = []
  grid.forEach((round, roundIndex) => round.forEach((slot, slotIndex) => {
    if (!slot) empty.push({ round: roundIndex, slot: slotIndex })
  }))
  return empty
}

export function isGridComplete(grid: AlchemyGrid): boolean {
  return getEmptyPositions(grid).length === 0
}

const pad = (value: number) => String(value).padStart(2, '0')

export function formatTxtDate(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// Sem nenhum dado do jogador: apenas a data/hora local.
export function buildAlchemyFileName(date: Date): string {
  return `alquimia-gfroyal-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.txt`
}

// Gera o conteudo do .txt. Lanca erro se a grade nao estiver completa (40/40).
export function buildAlchemyTxt(grid: AlchemyGrid, date: Date, labels: AlchemyTxtLabels = DEFAULT_TXT_LABELS): string {
  if (!isGridComplete(grid)) throw new Error('ALCHEMY_GRID_INCOMPLETE')
  const lines = [labels.title, `${labels.date}: ${formatTxtDate(date)}`]
  grid.forEach((round, roundIndex) => {
    lines.push('', `${labels.round} ${roundIndex + 1}`)
    round.forEach((slot, slotIndex) => {
      const filled = slot as NonNullable<AlchemySlot>
      lines.push(`- ${labels.slot} ${slotIndex + 1}: ${filled.item.id} - ${filled.item.name} x${filled.quantity}`)
    })
  })
  return `${lines.join('\n')}\n`
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function toSlot(value: unknown): AlchemySlot {
  if (!value || typeof value !== 'object') return null
  const { item, quantity } = value as { item?: Partial<AlchemyItem>; quantity?: unknown }
  if (!item || !Number.isSafeInteger(item.id) || typeof item.name !== 'string' || !isValidQuantity(quantity)) return null
  const iconUrl = typeof item.iconUrl === 'string' && item.iconUrl.startsWith('/icons/') ? item.iconUrl : null
  return { item: { id: item.id as number, name: item.name, iconUrl }, quantity }
}

// Restaura o rascunho; qualquer falha (storage indisponivel, JSON invalido) vira grade vazia.
export function loadDraft(storage: DraftStorage | null | undefined): AlchemyGrid {
  try {
    const raw = storage?.getItem(ALCHEMY_DRAFT_KEY)
    if (!raw) return createEmptyGrid()
    const parsed = JSON.parse(raw) as { grid?: unknown }
    if (!Array.isArray(parsed?.grid)) return createEmptyGrid()
    return createEmptyGrid().map((round, roundIndex) =>
      round.map((_, slotIndex) => toSlot((parsed.grid as unknown[][])[roundIndex]?.[slotIndex])),
    )
  } catch {
    return createEmptyGrid()
  }
}

export function saveDraft(storage: DraftStorage | null | undefined, grid: AlchemyGrid): boolean {
  try {
    if (!storage) return false
    if (countFilled(grid) === 0) storage.removeItem(ALCHEMY_DRAFT_KEY)
    else storage.setItem(ALCHEMY_DRAFT_KEY, JSON.stringify({ version: 1, grid }))
    return true
  } catch {
    return false
  }
}

export function getBrowserStorage(): DraftStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}
