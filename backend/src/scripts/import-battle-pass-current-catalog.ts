import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { prisma } from "../database/prisma.js";
import { BATTLE_PASS_REWARD_TYPE_ITEM, BATTLE_PASS_TOTAL_LEVELS } from "../modules/battle-pass/battle-pass.logic.js";

type Track = "FREE" | "PREMIUM";

type PreviewSlot = {
  level: number;
  track: Track;
  itemName: string;
  quantity: number;
};

type ImportSlot = PreviewSlot & {
  itemId: number | null;
};

type ExistingReward = {
  id: string;
  level: number;
  track: string;
  itemId: number;
  quantity: number;
  rewardType: string;
};

type PlannedAction =
  | { action: "create"; slot: ImportSlot }
  | { action: "existing"; slot: ImportSlot; rewardId: string }
  | { action: "conflict"; slot: ImportSlot; existing: ExistingReward };

const CONFIRM_TOKEN = "IMPORT_BATTLE_PASS_CATALOG";
const PREVIEW_SOURCE = resolve(
  process.cwd(),
  "..",
  "src",
  "features",
  "battle-pass",
  "data",
  "battlePassSeasonPreview.ts"
);

function parseArgs() {
  const args = new Set(process.argv.slice(2));
  const getValue = (name: string) => {
    const prefix = `${name}=`;
    return process.argv.slice(2).find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  };

  return {
    apply: args.has("--apply"),
    replace: args.has("--replace"),
    mapPath: getValue("--map"),
    confirm: getValue("--confirm"),
    reportPath: getValue("--report")
  };
}

function parsePreviewCatalog(source: string): PreviewSlot[] {
  const slots: PreviewSlot[] = [];
  const pattern =
    /\{\s*level:\s*(\d+),\s*track:\s*'([^']+)',\s*itemName:\s*'([^']+)',\s*quantity:\s*(\d+),/g;

  for (const match of source.matchAll(pattern)) {
    const level = Number(match[1]);
    const track = match[2] === "free" ? "FREE" : match[2] === "premium" ? "PREMIUM" : null;
    if (!track) continue;

    slots.push({
      level,
      track,
      itemName: match[3] ?? "",
      quantity: Number(match[4])
    });
  }

  return slots;
}

function loadMapping(mapPath: string | undefined) {
  if (!mapPath) return new Map<string, number>();

  const raw = JSON.parse(readFileSync(resolve(process.cwd(), mapPath), "utf8")) as Record<string, unknown>;
  const map = new Map<string, number>();

  for (const [key, value] of Object.entries(raw)) {
    if (!Number.isInteger(value) || Number(value) <= 0) {
      throw new Error(`Mapeamento invalido para ${key}: itemId deve ser inteiro positivo.`);
    }
    map.set(key, Number(value));
  }

  return map;
}

function resolveItemId(slot: PreviewSlot, mapping: Map<string, number>) {
  const bySlot = mapping.get(`${slot.track}:${slot.level}`);
  if (bySlot) return bySlot;

  return mapping.get(slot.itemName) ?? null;
}

function validateSlots(slots: ImportSlot[]) {
  const errors: string[] = [];
  const keys = new Set<string>();
  const freeCount = slots.filter((slot) => slot.track === "FREE").length;
  const premiumCount = slots.filter((slot) => slot.track === "PREMIUM").length;

  if (slots.length !== BATTLE_PASS_TOTAL_LEVELS * 2) {
    errors.push(`Esperado 50 slots; encontrado ${slots.length}.`);
  }
  if (freeCount !== BATTLE_PASS_TOTAL_LEVELS) {
    errors.push(`Esperado 25 FREE; encontrado ${freeCount}.`);
  }
  if (premiumCount !== BATTLE_PASS_TOTAL_LEVELS) {
    errors.push(`Esperado 25 PREMIUM; encontrado ${premiumCount}.`);
  }

  for (const slot of slots) {
    const key = `${slot.track}:${slot.level}`;
    if (keys.has(key)) errors.push(`Slot duplicado: ${key}.`);
    keys.add(key);

    if (!Number.isInteger(slot.level) || slot.level < 1 || slot.level > BATTLE_PASS_TOTAL_LEVELS) {
      errors.push(`Nivel invalido: ${key}.`);
    }
    if (!Number.isInteger(slot.quantity) || slot.quantity <= 0) {
      errors.push(`Quantidade invalida: ${key}.`);
    }
    if (!slot.itemName.trim()) {
      errors.push(`Nome visual ausente: ${key}.`);
    }
  }

  return errors;
}

function buildPlan(slots: ImportSlot[], existingRewards: ExistingReward[]): PlannedAction[] {
  const existingBySlot = new Map(
    existingRewards.map((reward) => [`${reward.track}:${reward.level}`, reward])
  );

  return slots.map((slot) => {
    const existing = existingBySlot.get(`${slot.track}:${slot.level}`);
    if (!existing) return { action: "create", slot };

    if (
      slot.itemId === existing.itemId &&
      slot.quantity === existing.quantity &&
      existing.rewardType === BATTLE_PASS_REWARD_TYPE_ITEM
    ) {
      return { action: "existing", slot, rewardId: existing.id };
    }

    return { action: "conflict", slot, existing };
  });
}

async function main() {
  const args = parseArgs();
  const mapping = loadMapping(args.mapPath);
  const previewSource = readFileSync(PREVIEW_SOURCE, "utf8");
  const slots = parsePreviewCatalog(previewSource).map((slot) => ({
    ...slot,
    itemId: resolveItemId(slot, mapping)
  }));
  const validationErrors = validateSlots(slots);
  const unresolved = slots.filter((slot) => !slot.itemId);

  const seasons = await prisma.battlePassSeason.findMany({
    where: {
      status: "ACTIVE",
      startsAt: { lte: new Date() },
      endsAt: { gt: new Date() }
    },
    orderBy: [{ startsAt: "desc" }]
  });

  if (seasons.length !== 1) {
    throw new Error(`Esperado exatamente 1 temporada ativa; encontrado ${seasons.length}.`);
  }

  const season = seasons[0]!;
  const existingRewards = await prisma.battlePassReward.findMany({
    where: { seasonId: season.id },
    select: { id: true, level: true, track: true, itemId: true, quantity: true, rewardType: true }
  });
  const plan = buildPlan(slots, existingRewards);
  const conflicts = plan.filter((entry) => entry.action === "conflict");
  const itemIds = slots
    .map((slot) => slot.itemId)
    .filter((itemId): itemId is number => Boolean(itemId));
  const items = itemIds.length > 0
    ? await prisma.item.findMany({
        where: { id: { in: [...new Set(itemIds)] } },
        select: { id: true, name: true }
      })
    : [];
  const itemsById = new Map(items.map((item) => [item.id, item.name]));
  const missingItems = itemIds.filter((itemId) => !itemsById.has(itemId));

  const report = {
    source: PREVIEW_SOURCE,
    dryRun: !args.apply,
    season: {
      id: season.id,
      year: season.year,
      month: season.month,
      status: season.status,
      startsAt: season.startsAt.toISOString(),
      endsAt: season.endsAt.toISOString()
    },
    before: {
      rewards: existingRewards.length,
      free: existingRewards.filter((reward) => reward.track === "FREE").length,
      premium: existingRewards.filter((reward) => reward.track === "PREMIUM").length
    },
    summary: {
      slots: slots.length,
      free: slots.filter((slot) => slot.track === "FREE").length,
      premium: slots.filter((slot) => slot.track === "PREMIUM").length,
      unresolved: unresolved.length,
      missingItems: missingItems.length,
      create: plan.filter((entry) => entry.action === "create").length,
      existing: plan.filter((entry) => entry.action === "existing").length,
      conflicts: conflicts.length
    },
    validationErrors,
    unresolved,
    missingItems,
    conflicts,
    slots: slots.map((slot) => ({
      ...slot,
      databaseItemName: slot.itemId ? itemsById.get(slot.itemId) ?? null : null
    }))
  };

  const output = JSON.stringify(report, null, 2);
  console.log(output);

  if (args.reportPath) {
    const reportPath = resolve(process.cwd(), args.reportPath);
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, `${output}\n`, "utf8");
  }

  if (!args.apply) return;

  if (args.confirm !== CONFIRM_TOKEN) {
    throw new Error(`Para aplicar, use --confirm=${CONFIRM_TOKEN}.`);
  }
  if (validationErrors.length > 0 || unresolved.length > 0 || missingItems.length > 0) {
    throw new Error("Importacao bloqueada: ha slots invalidos, sem itemId ou itemIds inexistentes.");
  }
  if (conflicts.length > 0 && !args.replace) {
    throw new Error("Importacao bloqueada: ha conflitos; use --replace somente apos revisar o relatorio.");
  }

  await prisma.$transaction(async (tx) => {
    for (const entry of plan) {
      if (entry.action === "existing") continue;

      if (entry.action === "conflict") {
        await tx.battlePassReward.update({
          where: { id: entry.existing.id },
          data: {
            rewardType: BATTLE_PASS_REWARD_TYPE_ITEM,
            itemId: entry.slot.itemId!,
            quantity: entry.slot.quantity
          }
        });
        continue;
      }

      await tx.battlePassReward.create({
        data: {
          seasonId: season.id,
          level: entry.slot.level,
          track: entry.slot.track,
          rewardType: BATTLE_PASS_REWARD_TYPE_ITEM,
          itemId: entry.slot.itemId!,
          quantity: entry.slot.quantity
        }
      });
    }
  });

  const afterRewards = await prisma.battlePassReward.findMany({
    where: { seasonId: season.id },
    select: { track: true }
  });

  console.log(JSON.stringify({
    applied: true,
    seasonId: season.id,
    rewards: afterRewards.length,
    free: afterRewards.filter((reward) => reward.track === "FREE").length,
    premium: afterRewards.filter((reward) => reward.track === "PREMIUM").length
  }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
