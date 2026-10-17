// Import "where to obtain" data into item_sources from several reward .ini files.
//
//   npm run item-sources:import
//
// Each file has its own confirmed layout (validated: extracted item ids resolve
// 100% against "items"). One row is emitted per (item occurrence in a source).
//
//   family_tree  C_FamilyTree.ini  |V.1|16|  name=[5]; rewards in [15] as "id:qty;..."
//   beasts_tower C_BeastsTower.ini |V.1|7|   name=[2]; rewards in [5] as "id:qty;..."
//   activity     C_Activity.ini    |V.4|11|  name=[2]; rewards in [4] as "id x qty;..."
//   festival     C_Festival.ini    |V.4|32|  name=[1]; reward quads (id,name,qty,_) from [9]
//   rank_award   C_RankAward.ini   |V.5|65|  reward groups (id,name,qty,_,_) from [15]
//   star_reward  C_StarReward.ini  |V.1|8|   item=[5], qty=[7]
//   mentorship   C_MentorshipReward.ini |V.1|3| item=[2]
//   lottery      C_ElfLottery.ini  |V.2|9|   prize item=[4], qty=[5] ([0] is the token)
//
// C_DynamicEvent.ini is intentionally skipped: its reward field uses indirect
// "RewardItems <groupId>" references (not item ids), so item ids can't be
// confirmed. C_DropItem.ini (monster drops) is out of scope for this importer.

import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const INI_DIR = resolve(REPO_ROOT, "backend/game-data/ini");
const CHUNK_SIZE = 500;

type SourceRow = {
  itemId: number;
  quantity: number | null;
  rawFields: string[];
  sourceName: string | null;
  sourceType: string;
};

function readLogicalRecords(filePath: string): string[][] {
  if (!existsSync(filePath)) {
    return [];
  }

  const content = readIniText(filePath);
  const records: string[] = [];
  let current: string | undefined;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, "");

    if (/^\|V\./.test(line)) {
      if (current !== undefined) {
        records.push(current);
        current = undefined;
      }
      continue;
    }

    if (/^\d+\|/.test(line)) {
      if (current !== undefined) {
        records.push(current);
      }
      current = line;
      continue;
    }

    if (current !== undefined && line.trim() !== "") {
      current += `\n${line}`;
    }
  }

  if (current !== undefined) {
    records.push(current);
  }

  return records.map((record) => record.split("|").map((field) => field.trim()));
}

function positiveInt(value: string | undefined): number | null {
  const raw = (value ?? "").trim();
  return /^\d+$/.test(raw) && Number.parseInt(raw, 10) > 0 ? Number.parseInt(raw, 10) : null;
}

function nonEmpty(value: string | undefined): string | null {
  const raw = (value ?? "").trim();
  return raw === "" ? null : raw;
}

// Parse a "id:qty;id:qty;:;:" reward string into [{id, qty}].
function parseColonPairs(value: string | undefined): { id: number; qty: number | null }[] {
  const out: { id: number; qty: number | null }[] = [];
  for (const match of (value ?? "").matchAll(/(\d+)\s*:\s*(\d+)/g)) {
    const id = Number.parseInt(match[1] ?? "", 10);
    if (id > 0) {
      out.push({ id, qty: Number.parseInt(match[2] ?? "", 10) || null });
    }
  }
  return out;
}

type FileParser = (records: string[][]) => SourceRow[];

const PARSERS: Record<string, { file: string; parse: FileParser }> = {
  family_tree: {
    file: "C_FamilyTree.ini",
    parse: (records) =>
      records.flatMap((f) =>
        parseColonPairs(f[15]).map(({ id, qty }) => ({
          itemId: id,
          quantity: qty,
          sourceType: "family_tree",
          sourceName: nonEmpty(f[5]),
          rawFields: f
        }))
      )
  },
  beasts_tower: {
    file: "C_BeastsTower.ini",
    parse: (records) =>
      records.flatMap((f) =>
        parseColonPairs(f[5]).map(({ id, qty }) => ({
          itemId: id,
          quantity: qty,
          sourceType: "beasts_tower",
          sourceName: nonEmpty(f[2]),
          rawFields: f
        }))
      )
  },
  activity: {
    file: "C_Activity.ini",
    parse: (records) =>
      records.flatMap((f) => {
        const rows: SourceRow[] = [];
        for (const chunk of (f[4] ?? "").split(";")) {
          const tokens = chunk.trim().split(/\s+/);
          const id = positiveInt(tokens[0]);
          if (id === null) continue;
          const qty = tokens.length >= 3 ? Number.parseInt(tokens[tokens.length - 1] ?? "", 10) || null : null;
          rows.push({ itemId: id, quantity: qty, sourceType: "activity", sourceName: nonEmpty(f[2]), rawFields: f });
        }
        return rows;
      })
  },
  festival: {
    file: "C_Festival.ini",
    // reward quads (id, name, qty, code) from index 9, step 4
    parse: (records) =>
      records.flatMap((f) => {
        const rows: SourceRow[] = [];
        for (let i = 9; i + 2 < f.length; i += 4) {
          const id = positiveInt(f[i]);
          if (id === null || nonEmpty(f[i + 1]) === null) break;
          rows.push({
            itemId: id,
            quantity: Number.parseInt(f[i + 2] ?? "", 10) || null,
            sourceType: "festival",
            sourceName: nonEmpty(f[1]),
            rawFields: f
          });
        }
        return rows;
      })
  },
  rank_award: {
    file: "C_RankAward.ini",
    // reward groups (id, name, qty, code, _) from index 15, step 5
    parse: (records) =>
      records.flatMap((f) => {
        const rows: SourceRow[] = [];
        for (let i = 15; i + 2 < f.length; i += 5) {
          const id = positiveInt(f[i]);
          if (id === null || nonEmpty(f[i + 1]) === null) continue;
          rows.push({
            itemId: id,
            quantity: Number.parseInt(f[i + 2] ?? "", 10) || null,
            sourceType: "rank_award",
            sourceName: null,
            rawFields: f
          });
        }
        return rows;
      })
  },
  star_reward: {
    file: "C_StarReward.ini",
    parse: (records) =>
      records.flatMap((f) => {
        const id = positiveInt(f[5]);
        return id === null
          ? []
          : [{ itemId: id, quantity: Number.parseInt(f[7] ?? "", 10) || null, sourceType: "star_reward", sourceName: null, rawFields: f }];
      })
  },
  mentorship: {
    file: "C_MentorshipReward.ini",
    parse: (records) =>
      records.flatMap((f) => {
        const id = positiveInt(f[2]);
        return id === null
          ? []
          : [{ itemId: id, quantity: null, sourceType: "mentorship", sourceName: null, rawFields: f }];
      })
  },
  lottery: {
    file: "C_ElfLottery.ini",
    // [0] is the lottery token; the obtainable prize is [4] with quantity [5].
    parse: (records) =>
      records.flatMap((f) => {
        const id = positiveInt(f[4]);
        return id === null
          ? []
          : [{ itemId: id, quantity: Number.parseInt(f[5] ?? "", 10) || null, sourceType: "lottery", sourceName: null, rawFields: f }];
      })
  }
};

async function insertChunk(rows: SourceRow[]) {
  const params: unknown[] = [];
  const clauses: string[] = [];

  rows.forEach((row, index) => {
    const base = index * 5;
    clauses.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::jsonb)`);
    params.push(row.itemId, row.sourceType, row.sourceName, row.quantity, JSON.stringify(row.rawFields));
  });

  await prisma.$executeRawUnsafe(
    `INSERT INTO "item_sources" ("item_id", "source_type", "source_name", "quantity", "raw_fields")
     VALUES ${clauses.join(", ")}`,
    ...params
  );
}

async function main() {
  const allRows: SourceRow[] = [];
  const perType: Record<string, number> = {};

  for (const [type, { file, parse }] of Object.entries(PARSERS)) {
    const path = resolve(INI_DIR, file);

    if (!existsSync(path)) {
      console.warn(`Arquivo ausente, pulando: ${file}`);
      continue;
    }

    const rows = parse(readLogicalRecords(path));
    perType[type] = rows.length;
    allRows.push(...rows);
    console.log(`  ${basename(file)}: ${rows.length} linhas`);
  }

  try {
    await prisma.$executeRawUnsafe(`DELETE FROM "item_sources"`);

    for (let index = 0; index < allRows.length; index += CHUNK_SIZE) {
      await insertChunk(allRows.slice(index, index + CHUNK_SIZE));
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(`Importacao concluida: ${allRows.length} fontes importadas.`, perType);
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar fontes:", error);
  await prisma.$disconnect();
  process.exit(1);
});
