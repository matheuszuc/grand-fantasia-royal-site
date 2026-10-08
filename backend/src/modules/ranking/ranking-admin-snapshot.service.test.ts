import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const serviceSource = readFileSync(new URL("./ranking-season.service.ts", import.meta.url), "utf8");
const schemaSource = readFileSync(new URL("../../../prisma/schema.prisma", import.meta.url), "utf8");

function methodSource(name: string, nextName: string) {
  const start = serviceSource.indexOf(`async ${name}`);
  const end = serviceSource.indexOf(`async ${nextName}`, start);
  assert.notEqual(start, -1, `${name} deve existir`);
  assert.notEqual(end, -1, `${nextName} deve existir depois de ${name}`);
  return serviceSource.slice(start, end);
}

test("fotografia administrativa e persistida em modelo separado e sem reanchor", () => {
  const source = methodSource("captureAdminSnapshot", "listAdminSnapshots");
  assert.match(schemaSource, /model RankingAdminSnapshot/);
  assert.match(schemaSource, /@@map\("ranking_admin_snapshots"\)/);
  assert.doesNotMatch(source, /allowReanchor/);
  assert.match(source, /rankingAdminSnapshot\.create/);
  assert.doesNotMatch(source, /rankingSeasonHistory\.(create|update|delete)/);
  assert.doesNotMatch(source, /rankingSeasonBaseline\.(create|update|upsert|delete)/);
});

test("fotografia usa lock, cooldown e limite sem exclusao automatica", () => {
  const source = methodSource("captureAdminSnapshot", "listAdminSnapshots");
  assert.match(source, /acquireOperationLock/);
  assert.match(source, /ADMIN_SNAPSHOT_COOLDOWN_MS/);
  assert.match(source, /MAX_ADMIN_SNAPSHOTS/);
  assert.doesNotMatch(source, /delete/);
});

test("reset manual mantem historico e baselines na mesma transacao e leitura do jogo", () => {
  const source = methodSource("resetRankingSeason", "captureRankingSeasonSnapshot");
  assert.match(source, /prisma\.\$transaction/);
  assert.match(source, /acquireOperationLock/);
  assert.match(source, /const characters = await gfDatabaseService\.getActiveRankingCharacters\(null\)/);
  assert.match(source, /captureOfficialSnapshot\(tx, input, now, characters\)/);
  assert.match(source, /updateRankingBaselines\(tx, now, characters\)/);
});
