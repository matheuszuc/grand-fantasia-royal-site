// ItemType is the source of truth. These groups only organize the navigation
// menu; each group lists the raw ItemType codes it covers. The label/rarity maps
// come from the shared single source consumed by both backend and frontend.
import sharedMetadata from '../../../../shared/codex-item-metadata.json'

export type CodexCategory = {
  id: string
  label: string
  itemTypes: number[]
}

export const ITEM_TYPE_LABELS: Record<number, string> = Object.fromEntries(
  Object.entries(sharedMetadata.itemTypeLabels).map(([code, label]) => [Number(code), label]),
)

export function getItemTypeLabel(itemType: number | null | undefined): string | null {
  if (itemType === null || itemType === undefined) {
    return null
  }

  return ITEM_TYPE_LABELS[itemType] ?? `Tipo ${itemType}`
}

// Macro groups for the category menu. `itemTypes: []` means "no filter" (all).
export const CODEX_CATEGORIES: CodexCategory[] = [
  { id: 'all', label: 'Todas as categorias', itemTypes: [] },
  { id: 'weapons', label: 'Armas', itemTypes: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16] },
  { id: 'armor', label: 'Armaduras', itemTypes: [1, 2, 3, 4, 5, 6, 17] },
  { id: 'accessories', label: 'Acessórios', itemTypes: [18] },
  { id: 'ammo', label: 'Munições', itemTypes: [19, 20] },
  { id: 'consumables', label: 'Consumíveis', itemTypes: [22, 25, 48, 29, 63] },
  { id: 'materials', label: 'Materiais', itemTypes: [23, 24, 26, 33, 34, 32, 49] },
  { id: 'bags', label: 'Mochilas', itemTypes: [21, 47] },
  { id: 'elf', label: 'Elfo', itemTypes: [30, 31, 43, 51, 52, 53] },
  { id: 'kuso', label: 'Kuso', itemTypes: [35, 36, 37, 38, 39, 40, 41, 42, 50, 58] },
  { id: 'machines', label: 'Máquinas', itemTypes: [54, 55, 56, 57] },
  { id: 'treasures', label: 'Tesouros', itemTypes: [28, 61, 62] },
]

export type CodexRarity = {
  code: number
  label: string
  color: string
}

// Rarity scale (ItemQuality 1-7), adapted to the Royal palette
// (gold/midnight/crystal). Values come from the shared metadata file.
export const ITEM_QUALITY_META: Record<number, CodexRarity> = Object.fromEntries(
  Object.entries(sharedMetadata.itemQuality).map(([code, meta]) => [Number(code), meta]),
)

// Default name color when quality is absent/unknown.
export const DEFAULT_ITEM_COLOR = 'var(--parchment)'

export function getRarityColor(quality: number | null | undefined): string {
  if (quality === null || quality === undefined) {
    return DEFAULT_ITEM_COLOR
  }

  return ITEM_QUALITY_META[quality]?.color ?? DEFAULT_ITEM_COLOR
}

// PT labels for item_sources.source_type ("Onde Obter" section).
export const SOURCE_TYPE_LABELS: Record<string, string> = {
  family_tree: 'Árvore do Mundo',
  beasts_tower: 'Torre das Feras',
  activity: 'Atividade',
  festival: 'Evento Sazonal',
  rank_award: 'Recompensa de Rank',
  star_reward: 'Progressão de Estrelas',
  mentorship: 'Sistema de Mentor',
  lottery: 'Loteria do Elfo',
}

export function getSourceTypeLabel(sourceType: string): string {
  return SOURCE_TYPE_LABELS[sourceType] ?? sourceType
}

// The Tip/flavor text is stored with a leading game format code like "$7$".
// Strip it (and surrounding quotes) for display; keep the raw value in the DB.
export function stripFlavorPrefix(text: string | null | undefined): string {
  if (!text) return ''
  return text.replace(/^\s*\$\d+\$\s*/, '').trim()
}

export function getRarity(quality: number | null | undefined): CodexRarity | null {
  if (quality === null || quality === undefined) {
    return null
  }

  return ITEM_QUALITY_META[quality] ?? null
}
