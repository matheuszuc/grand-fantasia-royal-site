// Import Elf-companion combine recipes from C_ElfCombine.ini.
//
//   npm run craft:import
//
// This is a game-specific "combine via Elf companion" system, not generic
// crafting. Confirmed record layout (pipe-separated, header |V.3|40|):
//   [0]      recipe id
//   [1..8]   requirement fields (not fully decoded)
//   [9]      gold cost
//   [10]     output item id
//   [11]     output item name
//   [12..]   ingredient trios (itemId, name, quantity), dynamic count
//   [beyond] Elf mood/familiarity mechanic script ("#:If_ElfMood ...") — IGNORED
//
// An ingredient trio is only accepted while its itemId is a positive integer AND
// its name field is non-empty text; the first trio failing that ends the list.
// This cleanly separates real ingredients from the trailing mechanic values
// (e.g. a bare "100" whose "name" slot is empty). The full field array is stored
// in raw_fields so undecoded fields ([1..8], mechanic script) can be revisited.

import { existsSync, readFileSync } from "node:fs";
import { readIniText } from "../utils/read-ini-text.js";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { prisma } from "../database/prisma.js";

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../../../..");
const DEFAULT_PATH = resolve(REPO_ROOT, "backend/game-data/ini/C_ElfCombine.ini");
const CHUNK_SIZE = 500;

const PG_INT_MAX = 2147483647;
const PG_INT_MIN = -2147483648;

type CraftIngredient = {
  itemId: number;
  quantity: number | null;
};

type CraftRecipe = {
  goldCost: number | null;
  id: number;
  ingredients: CraftIngredient[];
  outputItemId: number;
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

    if (currentRecord !== undefined) {
      currentRecord += `\n${line}`;
    }
  }

  if (currentRecord !== undefined) {
    records.push(currentRecord);
  }

  return records;
}

function parsePositiveInt(value: string | undefined): number | null {
  const raw = (value ?? "").trim();

  if (!/^\d+$/.test(raw)) {
    return null;
  }

  const parsed = Number.parseInt(raw, 10);

  return parsed > 0 && parsed <= PG_INT_MAX ? parsed : null;
}

function parseIntOrNull(value: string | undefined): number | null {
  const raw = (value ?? "").trim();

  if (!/^-?\d+$/.test(raw)) {
    return null;
  }

  const parsed = Number.parseInt(raw, 10);

  return parsed >= PG_INT_MIN && parsed <= PG_INT_MAX ? parsed : null;
}

function isIngredientName(value: string | undefined): boolean {
  const raw = (value ?? "").trim();
  return raw !== "" && !/^-?\d+$/.test(raw);
}

function parseRecipes(filePath: string): CraftRecipe[] {
  const recipes: CraftRecipe[] = [];

  for (const record of readLogicalRecords(filePath)) {
    const fields = record.split("|");
    const id = parsePositiveInt(fields[0]);
    const outputItemId = parsePositiveInt(fields[10]);

    // Skip records without a standard item output at index 10 (e.g. upgrade
    // scrolls), rather than guessing at their variant layout.
    if (id === null || outputItemId === null) {
      continue;
    }

    const ingredients: CraftIngredient[] = [];

    for (let index = 12; index + 2 < fields.length; index += 3) {
      const itemId = parsePositiveInt(fields[index]);
      const name = fields[index + 1];

      if (itemId === null || !isIngredientName(name)) {
        break;
      }

      ingredients.push({ itemId, quantity: parseIntOrNull(fields[index + 2]) });
    }

    recipes.push({
      id,
      outputItemId,
      goldCost: parseIntOrNull(fields[9]),
      ingredients,
      rawFields: fields.map((field) => field.trim())
    });
  }

  return recipes;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const filePath = resolve(
    process.cwd(),
    args.get("elfcombine") ?? process.env.ELFCOMBINE_PATH ?? DEFAULT_PATH
  );

  console.log(`Processando ${basename(filePath)}...`);

  const recipes = parseRecipes(filePath);
  let importedRecipes = 0;
  let importedIngredients = 0;

  try {
    // Full reimport: clear both tables (ingredients first for the FK) then bulk
    // insert. Simpler and safe to re-run than per-row upserts.
    await prisma.$executeRawUnsafe(`DELETE FROM "craft_ingredients"`);
    await prisma.$executeRawUnsafe(`DELETE FROM "craft_recipes"`);

    for (let index = 0; index < recipes.length; index += CHUNK_SIZE) {
      const chunk = recipes.slice(index, index + CHUNK_SIZE);

      const recipeParams: unknown[] = [];
      const recipeClauses: string[] = [];

      chunk.forEach((recipe, rowIndex) => {
        const base = rowIndex * 4;
        recipeClauses.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}::jsonb, now())`);
        recipeParams.push(recipe.id, recipe.outputItemId, recipe.goldCost, JSON.stringify(recipe.rawFields));
      });

      await prisma.$executeRawUnsafe(
        `INSERT INTO "craft_recipes" ("id", "output_item_id", "gold_cost", "raw_fields", "updated_at")
         VALUES ${recipeClauses.join(", ")}`,
        ...recipeParams
      );
      importedRecipes += chunk.length;

      const ingredientParams: unknown[] = [];
      const ingredientClauses: string[] = [];

      for (const recipe of chunk) {
        for (const ingredient of recipe.ingredients) {
          const base = ingredientParams.length;
          ingredientClauses.push(`($${base + 1}, $${base + 2}, $${base + 3})`);
          ingredientParams.push(recipe.id, ingredient.itemId, ingredient.quantity);
        }
      }

      if (ingredientClauses.length > 0) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO "craft_ingredients" ("recipe_id", "item_id", "quantity")
           VALUES ${ingredientClauses.join(", ")}`,
          ...ingredientParams
        );
        importedIngredients += ingredientClauses.length;
      }
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(
    `Importacao concluida: ${importedRecipes} receitas, ${importedIngredients} ingredientes importados.`
  );
}

main().catch(async (error: unknown) => {
  console.error("Falha ao importar receitas:", error);
  await prisma.$disconnect();
  process.exit(1);
});
