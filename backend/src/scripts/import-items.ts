import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

// Repo root, computed from this script's location (backend/src/scripts/ -> up 3),
// so default .ini paths resolve regardless of the current working directory.
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");

type ItemSource = "item" | "itemmall";

// Total number of fields per record in C_Item.ini / C_ItemMall.ini (header `|V.16|93|`).
const ITEM_FIELD_COUNT = 93;

// Confirmed 0-based indices in C_Item.ini / C_ItemMall.ini.
const FIELD = {
  id: 0,
  iconFilename: 1,
  modelFilename: 3,
  name: 9,
  itemType: 10,
  equipType: 11,
  restrictLevel: 16,
  restrictClass: 23,
  itemQuality: 24,
  maxHp: 29,
  maxMp: 30,
  str: 31,
  con: 32,
  int: 33,
  vol: 34,
  dex: 35,
  attackRange: 38,
  attackSpeed: 39,
  attack: 40,
  physicoDefence: 42,
  magicDamage: 43,
  magicDefence: 44,
  hitRate: 45,
  dodgeRate: 46,
  elfSkillId: 72,
  maxDurability: 80,
  maxStack: 81,
  sysPrice: 83,
  tip: 92
} as const;

type ItemStats = {
  attack: number | null;
  attackRange: number | null;
  attackSpeed: number | null;
  con: number | null;
  dex: number | null;
  dodgeRate: number | null;
  elfSkillId: number | null;
  equipType: number | null;
  hitRate: number | null;
  int: number | null;
  itemQuality: number | null;
  itemType: number | null;
  magicDamage: number | null;
  magicDefence: number | null;
  maxDurability: number | null;
  maxHp: number | null;
  maxMp: number | null;
  maxStack: number | null;
  physicoDefence: number | null;
  restrictClassRaw: string | null;
  restrictLevel: number | null;
  str: number | null;
  sysPrice: number | null;
  vol: number | null;
};

type ClientItemRecord = {
  iconName: string;
  nameRaw: string;
  rawFields: string[];
  stats: ItemStats;
};

type TranslationRecord = {
  description: string | null;
  name: string;
};

type ItemUpsertInput = {
  description: string | null;
  iconName: string;
  id: number;
  name: string;
  nameRaw: string;
  rawFields: string[];
  source: ItemSource;
  stats: ItemStats;
};

type ImportPair = {
  clientPath: string;
  label: string;
  source: ItemSource;
  translationPath: string;
};

// Ordered DB columns for the batch INSERT (raw_fields is the last param column;
// updated_at is appended as a now() literal, created_at uses its default).
const INSERT_COLUMNS = [
  "id",
  "source",
  "icon_name",
  "name_raw",
  "name",
  "description",
  "item_type",
  "equip_type",
  "restrict_level",
  "restrict_class_raw",
  "item_quality",
  "str",
  "con",
  "int",
  "vol",
  "dex",
  "max_hp",
  "max_mp",
  "attack",
  "physico_defence",
  "magic_damage",
  "magic_defence",
  "hit_rate",
  "dodge_rate",
  "attack_range",
  "attack_speed",
  "max_durability",
  "max_stack",
  "sys_price",
  "elf_skill_id",
  "raw_fields"
] as const;

const RAW_FIELDS_INDEX = INSERT_COLUMNS.length - 1;

// Rows per INSERT statement. 500 rows * 31 columns = 15,500 bind params, well
// under PostgreSQL's 65,535 limit.
const CHUNK_SIZE = 500;

const DEFAULT_PATHS = {
  citem: resolve(REPO_ROOT, "backend/game-data/ini/C_Item.ini"),
  citemMall: resolve(REPO_ROOT, "backend/game-data/ini/C_ItemMall.ini"),
  titem: resolve(REPO_ROOT, "backend/game-data/ini/T_Item.ini"),
  titemMall: resolve(REPO_ROOT, "backend/game-data/ini/T_ItemMall.ini")
};

function parseArgs(argv: string[]) {
  const args = new Map<string, string>();

  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];

    if (!current || !current.startsWith("--")) {
      continue;
    }

    const [rawKey, inlineValue] = current.slice(2).split("=", 2);
    const nextValue = inlineValue ?? argv[index + 1];

    if (rawKey && nextValue && !nextValue.startsWith("--")) {
      args.set(rawKey, nextValue);

      if (inlineValue === undefined) {
        index += 1;
      }
    }
  }

  return args;
}

function resolveInputPath(value: string) {
  return resolve(process.cwd(), value);
}

function getInputPath(args: Map<string, string>, argName: string, envName: string, fallback: string) {
  return resolveInputPath(args.get(argName) ?? process.env[envName] ?? fallback);
}

function readLogicalRecords(filePath: string) {
  if (!existsSync(filePath)) {
    throw new Error(`Arquivo nao encontrado: ${filePath}`);
  }

  const content = readIniText(filePath);
  const records: string[] = [];
  let currentRecord: string | undefined;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trimEnd();

    if (line.trim() === "" || line.startsWith("#")) {
      continue;
    }

    if (/^\d+\|/.test(line)) {
      if (currentRecord) {
        records.push(currentRecord);
      }

      currentRecord = line;
      continue;
    }

    if (/^\|V\./.test(line)) {
      if (currentRecord) {
        records.push(currentRecord);
        currentRecord = undefined;
      }

      continue;
    }

    if (currentRecord) {
      currentRecord += `\n${line}`;
    }
  }

  if (currentRecord) {
    records.push(currentRecord);
  }

  return records;
}

function parsePositiveId(rawId: string) {
  const id = Number.parseInt(rawId, 10);

  return Number.isInteger(id) && id > 0 ? id : null;
}

// Split a record into exactly `limit` fields. Like PHP's explode($record, limit):
// the final field keeps any remaining "|" characters intact (the Tip/flavor text
// is the last field and may legitimately contain pipes).
function splitFields(record: string, limit: number) {
  const parts = record.split("|");

  if (parts.length <= limit) {
    return parts;
  }

  const head = parts.slice(0, limit - 1);
  head.push(parts.slice(limit - 1).join("|"));

  return head;
}

// Empty fields must become null, not 0.
// PostgreSQL INTEGER (4-byte) range. Values outside it are clamped to null (the
// verbatim value is still kept in raw_fields). sysPrice uses a BIGINT column and
// a wider parser instead (see parseBigIntField), since it can reach ~15e9.
const PG_INT_MIN = -2147483648;
const PG_INT_MAX = 2147483647;

function parseIntField(fields: string[], index: number): number | null {
  const raw = (fields[index] ?? "").trim();

  if (raw === "") {
    return null;
  }

  const value = Number.parseInt(raw, 10);

  if (!Number.isFinite(value) || value < PG_INT_MIN || value > PG_INT_MAX) {
    return null;
  }

  return value;
}

// Wider parser for BIGINT columns (sysPrice). Values up to Number.MAX_SAFE_INTEGER
// (~9e15) are safe as JS numbers; the game's max (~15e9) is well within that.
function parseBigIntField(fields: string[], index: number): number | null {
  const raw = (fields[index] ?? "").trim();

  if (raw === "") {
    return null;
  }

  const value = Number.parseInt(raw, 10);

  if (!Number.isSafeInteger(value)) {
    return null;
  }

  return value;
}

function parseTextField(fields: string[], index: number): string | null {
  const raw = (fields[index] ?? "").trim();

  return raw === "" ? null : raw;
}

function parseStats(fields: string[]): ItemStats {
  return {
    itemType: parseIntField(fields, FIELD.itemType),
    equipType: parseIntField(fields, FIELD.equipType),
    restrictLevel: parseIntField(fields, FIELD.restrictLevel),
    // Kept raw (hex bitmask). NOT decoded into class names yet — see Phase 4 TODO.
    restrictClassRaw: parseTextField(fields, FIELD.restrictClass),
    itemQuality: parseIntField(fields, FIELD.itemQuality),
    str: parseIntField(fields, FIELD.str),
    con: parseIntField(fields, FIELD.con),
    int: parseIntField(fields, FIELD.int),
    vol: parseIntField(fields, FIELD.vol),
    dex: parseIntField(fields, FIELD.dex),
    maxHp: parseIntField(fields, FIELD.maxHp),
    maxMp: parseIntField(fields, FIELD.maxMp),
    attack: parseIntField(fields, FIELD.attack),
    physicoDefence: parseIntField(fields, FIELD.physicoDefence),
    magicDamage: parseIntField(fields, FIELD.magicDamage),
    magicDefence: parseIntField(fields, FIELD.magicDefence),
    hitRate: parseIntField(fields, FIELD.hitRate),
    dodgeRate: parseIntField(fields, FIELD.dodgeRate),
    attackRange: parseIntField(fields, FIELD.attackRange),
    attackSpeed: parseIntField(fields, FIELD.attackSpeed),
    maxDurability: parseIntField(fields, FIELD.maxDurability),
    maxStack: parseIntField(fields, FIELD.maxStack),
    sysPrice: parseBigIntField(fields, FIELD.sysPrice),
    elfSkillId: parseIntField(fields, FIELD.elfSkillId)
  };
}

function parseClientItems(filePath: string) {
  const records = new Map<number, ClientItemRecord>();

  for (const record of readLogicalRecords(filePath)) {
    const fields = splitFields(record, ITEM_FIELD_COUNT);
    const id = parsePositiveId(fields[FIELD.id] ?? "");

    if (id === null) {
      continue;
    }

    const iconName = (fields[FIELD.iconFilename] ?? "").trim();
    const nameRaw = (fields[FIELD.name] ?? "").trim();

    records.set(id, {
      iconName,
      nameRaw: nameRaw || `Item ${id}`,
      // Full cleaned field array (trimmed), preserved for future decoding.
      rawFields: fields.map((field) => field.trim()),
      stats: parseStats(fields)
    });
  }

  return records;
}

function parseTranslations(filePath: string) {
  const records = new Map<number, TranslationRecord>();

  for (const record of readLogicalRecords(filePath)) {
    const fields = record.split("|");
    const id = parsePositiveId(fields[0] ?? "");

    if (id === null) {
      continue;
    }

    const descriptionFields = fields.slice(2);

    while (descriptionFields.at(-1) === "") {
      descriptionFields.pop();
    }

    const name = (fields[1] ?? "").trim();
    const description = descriptionFields.join("|").trim();

    records.set(id, {
      description: description || null,
      name
    });
  }

  return records;
}

function buildImportRows(pair: ImportPair) {
  const clientItems = parseClientItems(pair.clientPath);
  const translations = parseTranslations(pair.translationPath);
  const rows: ItemUpsertInput[] = [];

  for (const [id, clientItem] of clientItems.entries()) {
    const translation = translations.get(id);
    const translatedName = translation?.name.trim();

    rows.push({
      id,
      source: pair.source,
      iconName: clientItem.iconName,
      nameRaw: clientItem.nameRaw,
      name: translatedName || clientItem.nameRaw,
      description: translation?.description ?? null,
      rawFields: clientItem.rawFields,
      stats: clientItem.stats
    });
  }

  return rows.sort((left, right) => left.id - right.id);
}

// Flatten a row into the flat Prisma column shape (stats spread out; "int" is
// mapped to the Prisma field "intel").
function rowValues(row: ItemUpsertInput): unknown[] {
  const { stats } = row;

  return [
    row.id,
    row.source,
    row.iconName,
    row.nameRaw,
    row.name,
    row.description,
    stats.itemType,
    stats.equipType,
    stats.restrictLevel,
    stats.restrictClassRaw,
    stats.itemQuality,
    stats.str,
    stats.con,
    stats.int,
    stats.vol,
    stats.dex,
    stats.maxHp,
    stats.maxMp,
    stats.attack,
    stats.physicoDefence,
    stats.magicDamage,
    stats.magicDefence,
    stats.hitRate,
    stats.dodgeRate,
    stats.attackRange,
    stats.attackSpeed,
    stats.maxDurability,
    stats.maxStack,
    stats.sysPrice,
    stats.elfSkillId,
    JSON.stringify(row.rawFields)
  ];
}

// Build a multi-row "INSERT ... ON CONFLICT (id) DO UPDATE" for a chunk of rows.
function buildChunkStatement(chunk: ItemUpsertInput[]) {
  const columnCount = INSERT_COLUMNS.length;
  const params: unknown[] = [];
  const rowClauses: string[] = [];

  chunk.forEach((row, rowIndex) => {
    const base = rowIndex * columnCount;
    const placeholders = INSERT_COLUMNS.map((_, columnIndex) => {
      const position = base + columnIndex + 1;
      return columnIndex === RAW_FIELDS_INDEX ? `$${position}::jsonb` : `$${position}`;
    });
    // updated_at set with now() here since we bypass Prisma's @updatedAt.
    rowClauses.push(`(${placeholders.join(", ")}, now())`);
    params.push(...rowValues(row));
  });

  const columnList = INSERT_COLUMNS.map((column) => `"${column}"`).join(", ");
  const updateAssignments = INSERT_COLUMNS.filter((column) => column !== "id")
    .map((column) => `"${column}" = EXCLUDED."${column}"`)
    .concat('"updated_at" = now()')
    .join(", ");

  const sql = `INSERT INTO "items" (${columnList}, "updated_at") VALUES ${rowClauses.join(
    ", "
  )} ON CONFLICT ("id") DO UPDATE SET ${updateAssignments}`;

  return { params, sql };
}

async function upsertChunk(chunk: ItemUpsertInput[]) {
  const { sql, params } = buildChunkStatement(chunk);
  await prisma.$executeRawUnsafe(sql, ...params);
}

function chunkRows<T>(rows: T[], size: number): T[][] {
  const chunks: T[][] = [];

  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }

  return chunks;
}

async function importPair(pair: ImportPair) {
  console.log(`Processando ${basename(pair.clientPath)} + ${basename(pair.translationPath)}...`);

  const rows = buildImportRows(pair);
  // Conta em lotes: com mais de ~32 mil ids um unico IN estoura o limite de
  // parametros do Postgres (32767).
  let existingBefore = 0;
  for (const idChunk of chunkRows(rows.map((row) => row.id), 10_000)) {
    existingBefore += await prisma.item.count({ where: { id: { in: idChunk } } });
  }
  const chunks = chunkRows(rows, CHUNK_SIZE);
  let imported = 0;
  let errors = 0;

  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];

    if (!chunk) {
      continue;
    }

    try {
      await upsertChunk(chunk);
      imported += chunk.length;
    } catch (error) {
      // Fall back to single-row inserts so one bad record does not drop the
      // whole batch; count and log the individual failures.
      console.error(`Lote ${index + 1} falhou, reprocessando linha a linha...`, error);

      for (const row of chunk) {
        try {
          await upsertChunk([row]);
          imported += 1;
        } catch (rowError) {
          errors += 1;
          console.error(`Erro ao importar item ${row.id}:`, rowError);
        }
      }
    }

    const processed = Math.min((index + 1) * CHUNK_SIZE, rows.length);
    console.log(`  ${pair.label}: ${processed}/${rows.length} processados...`);
  }

  const inserted = Math.max(0, imported - existingBefore);
  const updated = Math.min(existingBefore, imported);

  console.log(
    `  ${pair.label}: ${inserted} inseridos, ${updated} atualizados, 0 ignorados, ${errors} erros`
  );

  return { errors, imported, inserted, updated };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const pairs: ImportPair[] = [
    {
      label: "item",
      source: "item",
      clientPath: getInputPath(args, "citem", "CITEM_PATH", DEFAULT_PATHS.citem),
      translationPath: getInputPath(args, "titem", "TITEM_PATH", DEFAULT_PATHS.titem)
    },
    {
      label: "itemmall",
      source: "itemmall",
      clientPath: getInputPath(args, "citem-mall", "CITEM_MALL_PATH", DEFAULT_PATHS.citemMall),
      translationPath: getInputPath(args, "titem-mall", "TITEM_MALL_PATH", DEFAULT_PATHS.titemMall)
    }
  ];

  let totalImported = 0;
  let totalInserted = 0;
  let totalUpdated = 0;
  let totalErrors = 0;

  try {
    for (const pair of pairs) {
      const result = await importPair(pair);
      totalImported += result.imported;
      totalInserted += result.inserted;
      totalUpdated += result.updated;
      totalErrors += result.errors;
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(
    `Importacao concluida: ${totalImported} itens processados, ${totalInserted} inseridos, ${totalUpdated} atualizados, 0 ignorados, ${totalErrors} erros`
  );
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar itens:", error);
  await prisma.$disconnect();
  process.exit(1);
});
