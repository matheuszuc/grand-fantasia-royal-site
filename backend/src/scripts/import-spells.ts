// Import spells/talents from T_Spell.ini into the "spells" table.
//
//   npm run spells:import
//
// Record layout (pipe-separated, multi-line like C_Item's Tip):
//   id | name | <#categoryCode# + multi-line description> | (trailing empty)
// The 3rd field bundles a leading "#N#" category code followed by the
// description text (which may contain inline "#N#" value placeholders and span
// several lines). We split those two apart; inline value codes are kept as-is.

import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const DEFAULT_PATH = resolve(REPO_ROOT, "backend/game-data/ini/T_Spell.ini");
const CHUNK_SIZE = 500;

type SpellRow = {
  category: string | null;
  description: string | null;
  id: number;
  name: string;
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

// Concatenate lines into logical records: a new record starts on a line matching
// ^\d+\| ; other lines belong to the previous record's last (text) field.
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

    if (currentRecord !== undefined) {
      currentRecord += `\n${line}`;
    }
  }

  if (currentRecord !== undefined) {
    records.push(currentRecord);
  }

  return records;
}

function parseSpells(filePath: string): SpellRow[] {
  const rows: SpellRow[] = [];

  for (const record of readLogicalRecords(filePath)) {
    const fields = record.split("|");
    const id = Number.parseInt(fields[0] ?? "", 10);

    if (!Number.isInteger(id) || id <= 0) {
      continue;
    }

    const name = (fields[1] ?? "").trim();
    const body = (fields[2] ?? "").trim();

    // Split a leading "#N#" category code from the description text.
    let category: string | null = null;
    let description: string | null = body || null;
    const match = body.match(/^\s*(#\d+#)\s*([\s\S]*)$/);

    if (match) {
      category = match[1] ?? null;
      description = (match[2] ?? "").trim() || null;
    }

    rows.push({
      id,
      name: name || `Talento ${id}`,
      category,
      description
    });
  }

  return rows;
}

function buildChunkStatement(chunk: SpellRow[]) {
  const params: unknown[] = [];
  const rowClauses: string[] = [];

  chunk.forEach((row, rowIndex) => {
    const base = rowIndex * 4;
    rowClauses.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, now())`);
    params.push(row.id, row.name, row.category, row.description);
  });

  const sql = `INSERT INTO "spells" ("id", "name", "category", "description", "updated_at")
    VALUES ${rowClauses.join(", ")}
    ON CONFLICT ("id") DO UPDATE SET
      "name" = EXCLUDED."name",
      "category" = EXCLUDED."category",
      "description" = EXCLUDED."description",
      "updated_at" = now()`;

  return { params, sql };
}

async function upsertChunk(chunk: SpellRow[]) {
  const { sql, params } = buildChunkStatement(chunk);
  await prisma.$executeRawUnsafe(sql, ...params);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const filePath = resolve(process.cwd(), args.get("tspell") ?? process.env.TSPELL_PATH ?? DEFAULT_PATH);

  console.log(`Processando ${basename(filePath)}...`);

  // O T_Spell.ini do cliente pode repetir o mesmo id; num upsert em lote isso falha
  // ("ON CONFLICT DO UPDATE cannot affect row a second time"). Mantem a ultima linha,
  // o mesmo resultado que o reprocessamento linha a linha ja produzia.
  const parsed = parseSpells(filePath);
  const rows = [...new Map(parsed.map((row) => [row.id, row])).values()];
  if (rows.length !== parsed.length) {
    console.log(`${parsed.length - rows.length} ids repetidos no arquivo; mantida a ultima ocorrencia.`);
  }
  let imported = 0;
  let errors = 0;

  try {
    for (let index = 0; index < rows.length; index += CHUNK_SIZE) {
      const chunk = rows.slice(index, index + CHUNK_SIZE);

      try {
        await upsertChunk(chunk);
        imported += chunk.length;
      } catch (error) {
        console.error(`Lote falhou, reprocessando linha a linha...`, error);

        for (const row of chunk) {
          try {
            await upsertChunk([row]);
            imported += 1;
          } catch (rowError) {
            errors += 1;
            console.error(`Erro ao importar talento ${row.id}:`, rowError);
          }
        }
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(`Importacao concluida: ${imported} talentos importados, ${errors} erros`);
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar talentos:", error);
  await prisma.$disconnect();
  process.exit(1);
});
