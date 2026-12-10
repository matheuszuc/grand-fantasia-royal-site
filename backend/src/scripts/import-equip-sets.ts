// Import equipment sets from C_EquipSet.ini.
//
//   npm run equip-sets:import
//
// Confirmed layout (header |V.3|22|):
//   [0]      set id
//   [1]      set name
//   [2]      set model code (e.g. "s80014") — NOT an item id, ignored
//   [4..22]  member item ids (numeric, with gaps; up to ~8 per set)
// Member ids are loose references to "items" (an id may not exist there).

import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const DEFAULT_PATH = resolve(REPO_ROOT, "backend/game-data/ini/C_EquipSet.ini");
const CHUNK_SIZE = 300;
const FIRST_ITEM_INDEX = 4;
// Ids de item cabem em INTEGER. Colunas de bitmask/flags do C_EquipSet trazem numeros
// enormes (ex.: 140000000000000000000000) que nao sao itens.
const MAX_ITEM_ID = 2_147_483_647;

type EquipSet = {
  id: number;
  itemIds: number[];
  name: string;
  rawFields: string[];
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

function readLogicalRecords(filePath: string) {
  if (!existsSync(filePath)) {
    throw new Error(`Arquivo nao encontrado: ${filePath}`);
  }

  const content = readIniText(filePath);
  const records: string[] = [];
  let currentRecord: string | undefined;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, "");

    if (/^\|V\./.test(line)) {
      if (currentRecord !== undefined) {
        records.push(currentRecord);
        currentRecord = undefined;
      }

      continue;
    }

    if (/^\d+\|/.test(line)) {
      if (currentRecord !== undefined) {
        records.push(currentRecord);
      }

      currentRecord = line;
      continue;
    }

    if (currentRecord !== undefined && line.trim() !== "") {
      currentRecord += `\n${line}`;
    }
  }

  if (currentRecord !== undefined) {
    records.push(currentRecord);
  }

  return records;
}

function parseEquipSets(filePath: string): EquipSet[] {
  const sets: EquipSet[] = [];

  for (const record of readLogicalRecords(filePath)) {
    const fields = record.split("|");
    const id = Number.parseInt(fields[0] ?? "", 10);

    if (!Number.isInteger(id) || id <= 0) {
      continue;
    }

    const name = (fields[1] ?? "").trim();

    const itemIds: number[] = [];
    const seen = new Set<number>();

    for (let index = FIRST_ITEM_INDEX; index < fields.length; index += 1) {
      const raw = (fields[index] ?? "").trim();

      if (!/^\d+$/.test(raw)) {
        continue;
      }

      const itemId = Number.parseInt(raw, 10);

      if (itemId > 0 && itemId <= MAX_ITEM_ID && !seen.has(itemId)) {
        seen.add(itemId);
        itemIds.push(itemId);
      }
    }

    sets.push({ id, name: name || `Conjunto ${id}`, itemIds, rawFields: fields.map((field) => field.trim()) });
  }

  return sets;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const filePath = resolve(process.cwd(), args.get("equipset") ?? process.env.EQUIPSET_PATH ?? DEFAULT_PATH);

  console.log(`Processando ${basename(filePath)}...`);

  const sets = parseEquipSets(filePath);
  let importedSets = 0;
  let importedItems = 0;

  try {
    // Tudo numa transacao: se algo falhar, as tabelas antigas continuam intactas.
    await prisma.$transaction(async (tx) => {
      // Full reimport: clear both tables (items first for the FK), then bulk insert.
      await tx.$executeRawUnsafe(`DELETE FROM "equip_set_items"`);
      await tx.$executeRawUnsafe(`DELETE FROM "equip_sets"`);

      for (let index = 0; index < sets.length; index += CHUNK_SIZE) {
        const chunk = sets.slice(index, index + CHUNK_SIZE);

        const setParams: unknown[] = [];
        const setClauses: string[] = [];

        chunk.forEach((set, rowIndex) => {
          const base = rowIndex * 3;
          setClauses.push(`($${base + 1}, $${base + 2}, $${base + 3}::jsonb, now())`);
          setParams.push(set.id, set.name, JSON.stringify(set.rawFields));
        });

        await tx.$executeRawUnsafe(
          `INSERT INTO "equip_sets" ("id", "name", "raw_fields", "updated_at") VALUES ${setClauses.join(", ")}`,
          ...setParams
        );
        importedSets += chunk.length;

        const itemParams: unknown[] = [];
        const itemClauses: string[] = [];

        for (const set of chunk) {
          for (const itemId of set.itemIds) {
            const base = itemParams.length;
            itemClauses.push(`($${base + 1}, $${base + 2})`);
            itemParams.push(set.id, itemId);
          }
        }

        if (itemClauses.length > 0) {
          await tx.$executeRawUnsafe(
            `INSERT INTO "equip_set_items" ("set_id", "item_id") VALUES ${itemClauses.join(", ")}`,
            ...itemParams
          );
          importedItems += itemClauses.length;
        }
      }
    }, { timeout: 120_000 });
  } finally {
    await prisma.$disconnect();
  }

  console.log(`Importacao concluida: ${importedSets} conjuntos, ${importedItems} itens de conjunto importados.`);
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar conjuntos:", error);
  await prisma.$disconnect();
  process.exit(1);
});
