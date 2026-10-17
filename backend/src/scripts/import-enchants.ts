// Import enchantments/special effects from C_Enchant.ini, using T_Enchant.ini
// for the translated (PT) name and effect text (falling back to the English
// C_Enchant text when a translation is missing).
//
//   npm run enchants:import
//
// Record layout (pipe-separated, header |V.10|63|, multi-line like C_Item's Tip):
//   C_Enchant: [0]=id, [5]=name, [last]=first effect line, then continuation
//              physical lines = additional effect lines.
//   T_Enchant: [0]=id, [1]=name, [2]=first effect line, then continuation lines.
// A new record starts only on a line matching ^\d+\| ; every other physical line
// is a continuation (an extra effect line) of the previous record.

import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const DEFAULT_CENCHANT = resolve(REPO_ROOT, "backend/game-data/ini/C_Enchant.ini");
const DEFAULT_TENCHANT = resolve(REPO_ROOT, "backend/game-data/ini/T_Enchant.ini");
const CHUNK_SIZE = 500;

const C_NAME_INDEX = 5;
const C_EFFECT_INDEX = 62; // last field (0-based) of the 63-field C_Enchant record
const T_NAME_INDEX = 1;
const T_EFFECT_INDEX = 2;

type EnchantRecord = {
  effects: string[];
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

    // Continuation line (extra effect). Keep it, even if blank lines separate it.
    if (currentRecord !== undefined && line.trim() !== "") {
      currentRecord += `\n${line}`;
    }
  }

  if (currentRecord !== undefined) {
    records.push(currentRecord);
  }

  return records;
}

// Strip a leading game format code ("$35$", "$12$ ...") and surrounding space.
function stripCodes(text: string) {
  return text.replace(/^\s*\$\d+\$\s*/, "").trim();
}

// The effect on the MAIN line is a whole field (may legitimately contain "|"),
// so only strip trailing padding pipes.
function cleanMainEffect(text: string) {
  return stripCodes(text.replace(/\|+\s*$/, ""));
}

// Continuation lines look like "EFFECT TEXT||<tier name>|" — the effect is only
// the first pipe-delimited chunk; the rest repeats the enchant name.
function cleanContinuationEffect(line: string) {
  return stripCodes(line.split("|")[0] ?? "");
}

function parseEnchantFile(filePath: string, nameIndex: number, effectIndex: number) {
  const records = new Map<number, EnchantRecord>();

  for (const record of readLogicalRecords(filePath)) {
    const physicalLines = record.split("\n");
    const mainLine = physicalLines[0] ?? "";
    const fields = mainLine.split("|");
    const id = Number.parseInt(fields[0] ?? "", 10);

    if (!Number.isInteger(id) || id <= 0) {
      continue;
    }

    const name = (fields[nameIndex] ?? "").trim();

    const effects: string[] = [];
    // First effect = the effect field of the main line (from effectIndex to the
    // end, rejoined so an effect containing "|" survives).
    const firstEffect = cleanMainEffect(fields.slice(effectIndex).join("|"));

    if (firstEffect) {
      effects.push(firstEffect);
    }

    for (let index = 1; index < physicalLines.length; index += 1) {
      const effect = cleanContinuationEffect(physicalLines[index] ?? "");

      if (effect) {
        effects.push(effect);
      }
    }

    records.set(id, { id, name, effects });
  }

  return records;
}

function buildMergedEnchants(cPath: string, tPath: string): EnchantRecord[] {
  const english = parseEnchantFile(cPath, C_NAME_INDEX, C_EFFECT_INDEX);
  const translated = existsSync(tPath)
    ? parseEnchantFile(tPath, T_NAME_INDEX, T_EFFECT_INDEX)
    : new Map<number, EnchantRecord>();

  const merged: EnchantRecord[] = [];

  for (const [id, en] of english.entries()) {
    const pt = translated.get(id);
    // Prefer translated name/effects; fall back to English when missing.
    const name = pt?.name || en.name || `Encantamento ${id}`;
    const effects = pt && pt.effects.length > 0 ? pt.effects : en.effects;

    merged.push({ id, name, effects });
  }

  return merged;
}

async function upsertChunk(chunk: EnchantRecord[]) {
  const params: unknown[] = [];
  const rowClauses: string[] = [];

  chunk.forEach((row, rowIndex) => {
    const base = rowIndex * 3;
    rowClauses.push(`($${base + 1}, $${base + 2}, $${base + 3}::jsonb, now())`);
    params.push(row.id, row.name, JSON.stringify(row.effects));
  });

  await prisma.$executeRawUnsafe(
    `INSERT INTO "enchants" ("id", "name", "effects", "updated_at")
     VALUES ${rowClauses.join(", ")}
     ON CONFLICT ("id") DO UPDATE SET
       "name" = EXCLUDED."name",
       "effects" = EXCLUDED."effects",
       "updated_at" = now()`,
    ...params
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cPath = resolve(process.cwd(), args.get("cenchant") ?? process.env.CENCHANT_PATH ?? DEFAULT_CENCHANT);
  const tPath = resolve(process.cwd(), args.get("tenchant") ?? process.env.TENCHANT_PATH ?? DEFAULT_TENCHANT);

  console.log(`Processando ${basename(cPath)} + ${basename(tPath)}...`);

  const rows = buildMergedEnchants(cPath, tPath);
  let imported = 0;
  let errors = 0;

  try {
    for (let index = 0; index < rows.length; index += CHUNK_SIZE) {
      const chunk = rows.slice(index, index + CHUNK_SIZE);

      try {
        await upsertChunk(chunk);
        imported += chunk.length;
      } catch (error) {
        console.error("Lote falhou, reprocessando linha a linha...", error);

        for (const row of chunk) {
          try {
            await upsertChunk([row]);
            imported += 1;
          } catch (rowError) {
            errors += 1;
            console.error(`Erro ao importar encantamento ${row.id}:`, rowError);
          }
        }
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(`Importacao concluida: ${imported} encantamentos importados, ${errors} erros`);
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar encantamentos:", error);
  await prisma.$disconnect();
  process.exit(1);
});
