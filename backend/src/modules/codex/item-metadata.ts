// Metadata for decoded C_Item.ini fields. ItemType is the source of truth for
// categories; labels/rarity colors come from the shared file consumed by both
// backend and frontend (see shared/codex-item-metadata.json).
//
// The shared JSON lives outside backend/src (which has rootDir "src"), so it is
// read at runtime with fs rather than imported, avoiding a rootDir violation.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type ItemQualityMeta = {
  code: number;
  color: string;
  label: string;
};

type RestrictClassBit = {
  hex: string;
  name: string;
};

type SharedMetadata = {
  itemQuality: Record<string, ItemQualityMeta>;
  itemTypeLabels: Record<string, string>;
  restrictClassBits: RestrictClassBit[];
};

// backend/src/modules/codex -> up 4 -> repo root (same depth in src and dist).
const SHARED_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../shared/codex-item-metadata.json"
);

const shared = JSON.parse(readFileSync(SHARED_PATH, "utf8")) as SharedMetadata;

export const ITEM_TYPE_LABELS: Record<number, string> = Object.fromEntries(
  Object.entries(shared.itemTypeLabels).map(([code, label]) => [Number(code), label])
);

export const ITEM_QUALITY_META: Record<number, ItemQualityMeta> = Object.fromEntries(
  Object.entries(shared.itemQuality).map(([code, meta]) => [Number(code), meta])
);

export function getItemTypeLabel(itemType: number | null | undefined): string | null {
  if (itemType === null || itemType === undefined) {
    return null;
  }

  return ITEM_TYPE_LABELS[itemType] ?? `Tipo ${itemType}`;
}

export function getItemQualityMeta(quality: number | null | undefined): ItemQualityMeta | null {
  if (quality === null || quality === undefined) {
    return null;
  }

  return ITEM_QUALITY_META[quality] ?? null;
}

// Pre-parse the class bit table into {mask: bigint, name} in declared order.
const RESTRICT_CLASS_BITS: ReadonlyArray<{ mask: bigint; name: string }> = shared.restrictClassBits.map(
  (entry) => ({ mask: BigInt(entry.hex), name: entry.name })
);

// Parse a hex RestrictClass string (index 23) into a BigInt. Values can exceed
// Number's safe range, so BigInt is required. Returns null when empty/invalid.
function parseRestrictClassMask(raw: string | null | undefined): bigint | null {
  if (!raw) {
    return null;
  }

  const cleaned = raw.trim().replace(/^0x/i, "");

  if (cleaned === "" || !/^[0-9a-f]+$/i.test(cleaned)) {
    return null;
  }

  try {
    return BigInt(`0x${cleaned}`);
  } catch {
    return null;
  }
}

// Decode a RestrictClass hex bitmask into the list of allowed class names.
// Names are deduplicated (some classes span two bits) and order follows the bit
// table. Bits not present in the table (e.g. 0x80000000, unnamed) are ignored
// silently rather than surfaced as "undefined".
export function decodeRestrictClasses(raw: string | null | undefined): string[] {
  const mask = parseRestrictClassMask(raw);

  if (mask === null || mask === 0n) {
    return [];
  }

  const names: string[] = [];
  const seen = new Set<string>();

  for (const bit of RESTRICT_CLASS_BITS) {
    if ((mask & bit.mask) !== 0n && !seen.has(bit.name)) {
      seen.add(bit.name);
      names.push(bit.name);
    }
  }

  return names;
}
