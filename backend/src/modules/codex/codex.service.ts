import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { escapeLike } from "../../utils/escape-like.js";
import {
  decodeRestrictClasses,
  getItemQualityMeta,
  getItemTypeLabel,
  type ItemQualityMeta
} from "./item-metadata.js";

export type CodexItemSource = "item" | "itemmall";

export type CodexItemSummary = {
  description: string | null;
  iconName: string;
  id: number;
  itemQuality: number | null;
  itemType: number | null;
  itemTypeLabel: string | null;
  name: string;
  restrictLevel: number | null;
  source: CodexItemSource;
};

// Numeric stats shown in the detail page. Kept null when absent in the .ini
// (never 0) so the UI can decide to hide the row.
export type CodexItemStats = {
  attack: number | null;
  attackRange: number | null;
  attackSpeed: number | null;
  con: number | null;
  dex: number | null;
  dodgeRate: number | null;
  hitRate: number | null;
  int: number | null;
  magicDamage: number | null;
  magicDefence: number | null;
  maxHp: number | null;
  maxMp: number | null;
  physicoDefence: number | null;
  str: number | null;
  vol: number | null;
};

export type CodexCraftIngredient = {
  exists: boolean;
  iconName: string | null;
  itemId: number;
  itemQuality: number | null;
  name: string | null;
  quantity: number | null;
};

export type CodexCraftRecipe = {
  goldCost: number | null;
  id: number;
  ingredients: CodexCraftIngredient[];
};

export type CodexEnchant = {
  effects: string[];
  id: number;
  name: string;
};

export type CodexEquipSetItem = {
  exists: boolean;
  iconName: string | null;
  isCurrent: boolean;
  itemId: number;
  itemQuality: number | null;
  name: string | null;
};

export type CodexEquipSet = {
  id: number;
  items: CodexEquipSetItem[];
  name: string;
};

export type CodexObtainSource = {
  sourceName: string | null;
  sourceType: string;
};

export type CodexItemDetails = CodexItemSummary & {
  attackRange: number | null;
  attackSpeed: number | null;
  description: string | null;
  elfSkillId: number | null;
  elfSkillName: string | null;
  // Resolved enchantments (EnchantId=raw index 69, ExpertEnchantId=raw index 71);
  // null when the item has no enchant or the referenced id is missing.
  enchant: CodexEnchant | null;
  expertEnchant: CodexEnchant | null;
  // Equipment set(s) this item belongs to (usually 0 or 1).
  equipSets: CodexEquipSet[];
  // Whether this item is sold by any NPC store, and in how many distinct stores.
  soldByNpc: boolean;
  npcStoreCount: number;
  // Distinct "where to obtain" sources (dungeons, events, lottery, etc.).
  sources: CodexObtainSource[];
  equipType: number | null;
  itemQualityMeta: ItemQualityMeta | null;
  maxDurability: number | null;
  maxStack: number | null;
  // ModelFilename (raw index 3). Read from raw_fields so no schema change is
  // needed; null until items are re-imported with raw_fields populated.
  modelName: string | null;
  nameRaw: string;
  // Raw hex bitmask kept for reference, plus the decoded list of allowed class
  // names (deduplicated; empty when the item has no class restriction).
  restrictClassRaw: string | null;
  restrictClasses: string[];
  // Elf-companion combine recipes that produce this item (usually 0 or 1).
  craftRecipes: CodexCraftRecipe[];
  stats: CodexItemStats;
  sysPrice: number | null;
};

type ListItemsInput = {
  itemTypes?: number[];
  limit: number;
  page: number;
  search?: string;
  source?: CodexItemSource;
};

type CountRow = {
  count: bigint;
};

type ItemSummaryRow = {
  description: string | null;
  icon_name: string;
  id: number;
  item_quality: number | null;
  item_type: number | null;
  name: string;
  restrict_level: number | null;
  source: CodexItemSource;
};

type ItemDetailsRow = ItemSummaryRow & {
  attack: number | null;
  attack_range: number | null;
  attack_speed: number | null;
  con: number | null;
  elf_skill_name: string | null;
  raw_fields: unknown;
  dex: number | null;
  dodge_rate: number | null;
  elf_skill_id: number | null;
  equip_type: number | null;
  hit_rate: number | null;
  int: number | null;
  magic_damage: number | null;
  magic_defence: number | null;
  max_durability: number | null;
  max_hp: number | null;
  max_mp: number | null;
  max_stack: number | null;
  name_raw: string;
  physico_defence: number | null;
  restrict_class_raw: string | null;
  str: number | null;
  // BIGINT column: Prisma $queryRaw deserializes it as a JS bigint.
  sys_price: bigint | null;
  vol: number | null;
};

function buildWhereClause(search?: string, source?: CodexItemSource, itemTypes?: number[]) {
  const clauses: Prisma.Sql[] = [];

  if (source) {
    clauses.push(Prisma.sql`"source" = ${source}`);
  }

  if (itemTypes && itemTypes.length > 0) {
    clauses.push(Prisma.sql`"item_type" IN (${Prisma.join(itemTypes)})`);
  }

  const normalizedSearch = search?.trim();

  if (normalizedSearch) {
    const likeSearch = `%${escapeLike(normalizedSearch)}%`;
    const numericId = /^\d+$/.test(normalizedSearch) ? Number.parseInt(normalizedSearch, 10) : null;

    if (numericId !== null && Number.isSafeInteger(numericId)) {
      clauses.push(
        Prisma.sql`("id" = ${numericId} OR "name" ILIKE ${likeSearch} OR "name_raw" ILIKE ${likeSearch})`
      );
    } else {
      clauses.push(Prisma.sql`("name" ILIKE ${likeSearch} OR "name_raw" ILIKE ${likeSearch})`);
    }
  }

  if (clauses.length === 0) {
    return Prisma.empty;
  }

  return Prisma.sql`WHERE ${Prisma.join(clauses, " AND ")}`;
}

// raw_fields is the full cleaned 93-field array; index 3 is ModelFilename.
function readModelName(rawFields: unknown): string | null {
  if (!Array.isArray(rawFields)) {
    return null;
  }

  const model = rawFields[3];

  return typeof model === "string" && model.trim() !== "" ? model.trim() : null;
}

// Read a positive integer id from raw_fields[index] (e.g. EnchantId=69,
// ExpertEnchantId=71). Empty / "0" / non-numeric returns null.
function readRawId(rawFields: unknown, index: number): number | null {
  if (!Array.isArray(rawFields)) {
    return null;
  }

  const value = rawFields[index];

  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) {
    return null;
  }

  const parsed = Number.parseInt(value.trim(), 10);

  return parsed > 0 ? parsed : null;
}

type EnchantRow = {
  effects: unknown;
  id: number;
  name: string;
};

// Look up enchantments by id, returning a Map for O(1) resolution. Missing ids
// simply don't appear in the map (the caller omits that enchant slot).
async function fetchEnchants(ids: number[]): Promise<Map<number, CodexEnchant>> {
  const uniqueIds = [...new Set(ids)];

  if (uniqueIds.length === 0) {
    return new Map();
  }

  const rows = await prisma.$queryRaw<EnchantRow[]>`
    SELECT "id", "name", "effects"
    FROM "enchants"
    WHERE "id" IN (${Prisma.join(uniqueIds)})
  `;

  const byId = new Map<number, CodexEnchant>();

  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      name: row.name,
      effects: Array.isArray(row.effects) ? (row.effects as string[]) : []
    });
  }

  return byId;
}

type EquipSetRow = {
  icon_name: string | null;
  item_id: number;
  item_quality: number | null;
  name: string | null;
  set_id: number;
  set_name: string;
};

// Fetch every equipment set the given item belongs to, each with its full member
// list (member details resolved from "items"; isCurrent marks the item itself).
async function fetchEquipSets(itemId: number): Promise<CodexEquipSet[]> {
  const rows = await prisma.$queryRaw<EquipSetRow[]>`
    SELECT es."id" AS "set_id", es."name" AS "set_name",
      member."item_id", it."name", it."icon_name", it."item_quality"
    FROM "equip_sets" es
    JOIN "equip_set_items" self ON self."set_id" = es."id" AND self."item_id" = ${itemId}
    JOIN "equip_set_items" member ON member."set_id" = es."id"
    LEFT JOIN "items" it ON it."id" = member."item_id"
    ORDER BY es."id" ASC, member."id" ASC
  `;

  const bySet = new Map<number, CodexEquipSet>();

  for (const row of rows) {
    let set = bySet.get(row.set_id);

    if (!set) {
      set = { id: row.set_id, name: row.set_name, items: [] };
      bySet.set(row.set_id, set);
    }

    set.items.push({
      itemId: row.item_id,
      name: row.name,
      iconName: row.icon_name,
      itemQuality: row.item_quality,
      isCurrent: row.item_id === itemId,
      exists: row.name !== null
    });
  }

  return [...bySet.values()];
}

type ItemSourceRow = {
  source_name: string | null;
  source_type: string;
};

// Distinct obtain-sources for the item (deduped by type+name across the many
// reward rows that may reference the same source).
async function fetchItemSources(itemId: number): Promise<CodexObtainSource[]> {
  const rows = await prisma.$queryRaw<ItemSourceRow[]>`
    SELECT DISTINCT "source_type", "source_name"
    FROM "item_sources"
    WHERE "item_id" = ${itemId}
    ORDER BY "source_type" ASC, "source_name" ASC
  `;

  return rows.map((row) => ({ sourceType: row.source_type, sourceName: row.source_name }));
}

// Count of distinct NPC stores that sell the given item.
async function fetchNpcStoreCount(itemId: number): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(DISTINCT "store_id")::bigint AS "count"
    FROM "npc_store_items"
    WHERE "item_id" = ${itemId}
  `;

  return Number(rows[0]?.count ?? 0n);
}

type CraftRow = {
  gold_cost: number | null;
  ingredient_icon_name: string | null;
  ingredient_item_id: number | null;
  ingredient_name: string | null;
  ingredient_quality: number | null;
  quantity: number | null;
  recipe_id: number;
};

// Fetch every Elf-companion recipe whose output is this item, grouped into
// recipes with their ingredients. Ingredient names come from "items" via a LEFT
// JOIN, so an ingredient still lists (exists: false) if its item is unknown.
async function fetchCraftRecipes(outputItemId: number): Promise<CodexCraftRecipe[]> {
  const rows = await prisma.$queryRaw<CraftRow[]>`
    SELECT r."id" AS "recipe_id", r."gold_cost",
      ci."item_id" AS "ingredient_item_id", ci."quantity",
      it."name" AS "ingredient_name", it."icon_name" AS "ingredient_icon_name",
      it."item_quality" AS "ingredient_quality"
    FROM "craft_recipes" r
    LEFT JOIN "craft_ingredients" ci ON ci."recipe_id" = r."id"
    LEFT JOIN "items" it ON it."id" = ci."item_id"
    WHERE r."output_item_id" = ${outputItemId}
    ORDER BY r."id" ASC, ci."id" ASC
  `;

  const byRecipe = new Map<number, CodexCraftRecipe>();

  for (const row of rows) {
    let recipe = byRecipe.get(row.recipe_id);

    if (!recipe) {
      recipe = { id: row.recipe_id, goldCost: row.gold_cost, ingredients: [] };
      byRecipe.set(row.recipe_id, recipe);
    }

    if (row.ingredient_item_id !== null) {
      recipe.ingredients.push({
        itemId: row.ingredient_item_id,
        quantity: row.quantity,
        name: row.ingredient_name,
        iconName: row.ingredient_icon_name,
        itemQuality: row.ingredient_quality,
        exists: row.ingredient_name !== null
      });
    }
  }

  return [...byRecipe.values()];
}

function toSummary(row: ItemSummaryRow): CodexItemSummary {
  return {
    id: row.id,
    name: row.name,
    iconName: row.icon_name,
    source: row.source,
    itemType: row.item_type,
    itemTypeLabel: getItemTypeLabel(row.item_type),
    itemQuality: row.item_quality,
    restrictLevel: row.restrict_level,
    description: row.description
  };
}

function toDetails(
  row: ItemDetailsRow,
  craftRecipes: CodexCraftRecipe[],
  enchant: CodexEnchant | null,
  expertEnchant: CodexEnchant | null,
  equipSets: CodexEquipSet[],
  npcStoreCount: number,
  sources: CodexObtainSource[]
): CodexItemDetails {
  return {
    ...toSummary(row),
    nameRaw: row.name_raw,
    description: row.description,
    itemQualityMeta: getItemQualityMeta(row.item_quality),
    equipType: row.equip_type,
    restrictClassRaw: row.restrict_class_raw,
    restrictClasses: decodeRestrictClasses(row.restrict_class_raw),
    craftRecipes,
    enchant,
    expertEnchant,
    equipSets,
    soldByNpc: npcStoreCount > 0,
    npcStoreCount,
    sources,
    elfSkillId: row.elf_skill_id,
    elfSkillName: row.elf_skill_name,
    // Convert bigint -> number for JSON serialization (values are < 2^53).
    sysPrice: row.sys_price === null ? null : Number(row.sys_price),
    maxDurability: row.max_durability,
    maxStack: row.max_stack,
    modelName: readModelName(row.raw_fields),
    attackRange: row.attack_range,
    attackSpeed: row.attack_speed,
    stats: {
      str: row.str,
      con: row.con,
      int: row.int,
      vol: row.vol,
      dex: row.dex,
      maxHp: row.max_hp,
      maxMp: row.max_mp,
      attack: row.attack,
      physicoDefence: row.physico_defence,
      magicDamage: row.magic_damage,
      magicDefence: row.magic_defence,
      hitRate: row.hit_rate,
      dodgeRate: row.dodge_rate,
      attackRange: row.attack_range,
      attackSpeed: row.attack_speed
    }
  };
}

export const codexService = {
  async listItems(input: ListItemsInput) {
    const page = Math.max(1, input.page);
    const limit = Math.min(Math.max(1, input.limit), 120);
    const offset = (page - 1) * limit;
    const whereClause = buildWhereClause(input.search, input.source, input.itemTypes);

    const [items, countRows] = await Promise.all([
      prisma.$queryRaw<ItemSummaryRow[]>`
        SELECT "id", "name", "icon_name", "source", "item_type", "item_quality", "restrict_level", "description"
        FROM "items"
        ${whereClause}
        ORDER BY "name" ASC, "id" ASC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*)::bigint AS "count"
        FROM "items"
        ${whereClause}
      `
    ]);

    const total = Number(countRows[0]?.count ?? 0n);
    const pages = Math.max(1, Math.ceil(total / limit));

    return {
      items: items.map(toSummary),
      total,
      page,
      pages
    };
  },

  async getItemById(id: number) {
    const rows = await prisma.$queryRaw<ItemDetailsRow[]>`
      SELECT i."id", i."name", i."name_raw", i."icon_name", i."description", i."source",
        i."item_type", i."equip_type", i."item_quality", i."restrict_level", i."restrict_class_raw",
        i."str", i."con", i."int", i."vol", i."dex", i."max_hp", i."max_mp",
        i."attack", i."physico_defence", i."magic_damage", i."magic_defence",
        i."hit_rate", i."dodge_rate", i."attack_range", i."attack_speed",
        i."max_durability", i."max_stack", i."sys_price", i."elf_skill_id", i."raw_fields",
        s."name" AS "elf_skill_name"
      FROM "items" i
      LEFT JOIN "spells" s ON s."id" = i."elf_skill_id"
      WHERE i."id" = ${id}
      LIMIT 1
    `;

    const row = rows[0];

    if (!row) {
      return null;
    }

    const enchantId = readRawId(row.raw_fields, 69);
    const expertEnchantId = readRawId(row.raw_fields, 71);

    const [craftRecipes, enchantMap, equipSets, npcStoreCount, sources] = await Promise.all([
      fetchCraftRecipes(id),
      fetchEnchants([enchantId, expertEnchantId].filter((value): value is number => value !== null)),
      fetchEquipSets(id),
      fetchNpcStoreCount(id),
      fetchItemSources(id)
    ]);

    const enchant = enchantId !== null ? enchantMap.get(enchantId) ?? null : null;
    const expertEnchant = expertEnchantId !== null ? enchantMap.get(expertEnchantId) ?? null : null;

    // Log referenced-but-missing enchant ids for future investigation.
    if (enchantId !== null && enchant === null) {
      console.warn(`Enchant ${enchantId} referenciado pelo item ${id} nao encontrado.`);
    }
    if (expertEnchantId !== null && expertEnchant === null) {
      console.warn(`ExpertEnchant ${expertEnchantId} referenciado pelo item ${id} nao encontrado.`);
    }

    return toDetails(row, craftRecipes, enchant, expertEnchant, equipSets, npcStoreCount, sources);
  }
};
