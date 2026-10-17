// Import NPC stores from C_Store.ini.
//
//   npm run npc-stores:import
//
// Confirmed layout (header |V.2|182|):
//   [0]      store id
//   [1]      unused
//   [2..]    item trios (item_id, name, quantity), repeated; stop at the first
//            trio whose name field is empty (same rule as craft_ingredients).
// item ids are loose references to "items"; the .ini name is kept as a fallback.

import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const DEFAULT_PATH = resolve(REPO_ROOT, "backend/game-data/ini/C_Store.ini");
const CHUNK_SIZE = 200;
const FIRST_ITEM_INDEX = 2;

type StoreItem = {
  itemId: number;
  name: string | null;
};

type NpcStore = {
  id: number;
  items: StoreItem[];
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

function parseStores(filePath: string): NpcStore[] {
  const stores: NpcStore[] = [];

  for (const record of readLogicalRecords(filePath)) {
    const fields = record.split("|");
    const id = Number.parseInt(fields[0] ?? "", 10);

    if (!Number.isInteger(id) || id <= 0) {
      continue;
    }

    const items: StoreItem[] = [];

    for (let index = FIRST_ITEM_INDEX; index + 2 < fields.length; index += 3) {
      const rawId = (fields[index] ?? "").trim();
      const name = (fields[index + 1] ?? "").trim();

      // Stop at the first trio without a positive id and a non-empty name.
      if (!/^\d+$/.test(rawId) || Number.parseInt(rawId, 10) <= 0 || name === "") {
        break;
      }

      items.push({ itemId: Number.parseInt(rawId, 10), name });
    }

    stores.push({ id, items, rawFields: fields.map((field) => field.trim()) });
  }

  return stores;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const filePath = resolve(process.cwd(), args.get("store") ?? process.env.STORE_PATH ?? DEFAULT_PATH);

  console.log(`Processando ${basename(filePath)}...`);

  const stores = parseStores(filePath);
  let importedStores = 0;
  let importedItems = 0;

  try {
    await prisma.$executeRawUnsafe(`DELETE FROM "npc_store_items"`);
    await prisma.$executeRawUnsafe(`DELETE FROM "npc_stores"`);

    for (let index = 0; index < stores.length; index += CHUNK_SIZE) {
      const chunk = stores.slice(index, index + CHUNK_SIZE);

      const storeParams: unknown[] = [];
      const storeClauses: string[] = [];

      chunk.forEach((store, rowIndex) => {
        const base = rowIndex * 2;
        storeClauses.push(`($${base + 1}, $${base + 2}::jsonb, now())`);
        storeParams.push(store.id, JSON.stringify(store.rawFields));
      });

      await prisma.$executeRawUnsafe(
        `INSERT INTO "npc_stores" ("id", "raw_fields", "updated_at") VALUES ${storeClauses.join(", ")}`,
        ...storeParams
      );
      importedStores += chunk.length;

      const itemParams: unknown[] = [];
      const itemClauses: string[] = [];

      for (const store of chunk) {
        for (const item of store.items) {
          const base = itemParams.length;
          itemClauses.push(`($${base + 1}, $${base + 2}, $${base + 3})`);
          itemParams.push(store.id, item.itemId, item.name);
        }
      }

      if (itemClauses.length > 0) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO "npc_store_items" ("store_id", "item_id", "name") VALUES ${itemClauses.join(", ")}`,
          ...itemParams
        );
        importedItems += itemClauses.length;
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(`Importacao concluida: ${importedStores} lojas, ${importedItems} itens de loja importados.`);
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar lojas:", error);
  await prisma.$disconnect();
  process.exit(1);
});
