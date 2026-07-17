export type CodexItemSource = 'item' | 'itemmall'

export type CodexItemSummary = {
  id: number
  name: string
  iconName: string
  source: CodexItemSource
  itemType: number | null
  itemTypeLabel: string | null
  itemQuality: number | null
  restrictLevel: number | null
  description: string | null
}

export type CodexItemQualityMeta = {
  code: number
  label: string
  color: string
}

export type CodexItemStats = {
  str: number | null
  con: number | null
  int: number | null
  vol: number | null
  dex: number | null
  maxHp: number | null
  maxMp: number | null
  attack: number | null
  physicoDefence: number | null
  magicDamage: number | null
  magicDefence: number | null
  hitRate: number | null
  dodgeRate: number | null
  attackRange: number | null
  attackSpeed: number | null
}

export type CodexCraftIngredient = {
  itemId: number
  quantity: number | null
  name: string | null
  iconName: string | null
  itemQuality: number | null
  exists: boolean
}

export type CodexEnchant = {
  id: number
  name: string
  effects: string[]
}

export type CodexEquipSetItem = {
  itemId: number
  name: string | null
  iconName: string | null
  itemQuality: number | null
  isCurrent: boolean
  exists: boolean
}

export type CodexEquipSet = {
  id: number
  name: string
  items: CodexEquipSetItem[]
}

export type CodexObtainSource = {
  sourceType: string
  sourceName: string | null
}

export type CodexCraftRecipe = {
  id: number
  goldCost: number | null
  ingredients: CodexCraftIngredient[]
}

export type CodexItemDetails = CodexItemSummary & {
  nameRaw: string
  description: string | null
  itemQualityMeta: CodexItemQualityMeta | null
  equipType: number | null
  restrictClassRaw: string | null
  restrictClasses: string[]
  elfSkillId: number | null
  elfSkillName: string | null
  enchant: CodexEnchant | null
  expertEnchant: CodexEnchant | null
  equipSets: CodexEquipSet[]
  soldByNpc: boolean
  npcStoreCount: number
  sources: CodexObtainSource[]
  sysPrice: number | null
  maxDurability: number | null
  maxStack: number | null
  modelName: string | null
  attackRange: number | null
  attackSpeed: number | null
  craftRecipes: CodexCraftRecipe[]
  stats: CodexItemStats
}

export type CodexItemsResponse = {
  items: CodexItemSummary[]
  total: number
  page: number
  pages: number
}
