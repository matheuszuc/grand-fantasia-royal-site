import assert from "node:assert/strict";
import test from "node:test";

import { calculateInvitationActivity } from "./invitation-activity.logic.js";

function calculate(overrides: Partial<Parameters<typeof calculateInvitationActivity>[0]> = {}) {
  return calculateInvitationActivity({
    activityDateKey: "2026-08-14",
    previousSnapshotDateKey: "2026-08-13",
    previousTotalXp: 100n,
    previousTotalGold: 200n,
    totalXp: 100n,
    totalGold: 200n,
    missionCompleted: false,
    currentStreak: 0,
    lastActivityDateKey: null,
    ...overrides
  });
}

test("aumento de XP ou Gold marca atividade e incrementa dias consecutivos", () => {
  assert.deepEqual(calculate({ totalXp: 101n }), { active: true, metricsIncreased: true, nextStreak: 1 });
  assert.deepEqual(
    calculate({ totalGold: 201n, currentStreak: 4, lastActivityDateKey: "2026-08-13" }),
    { active: true, metricsIncreased: true, nextStreak: 5 }
  );
});

test("missao conta como atividade mesmo sem aumento de XP ou Gold", () => {
  assert.equal(calculate({ missionCompleted: true }).active, true);
});

test("dia inteiro sem atividade reseta o streak para zero", () => {
  assert.equal(calculate({ currentStreak: 4, lastActivityDateKey: "2026-08-13" }).nextStreak, 0);
});

test("lacuna entre snapshots nao presume atividade consecutiva por aumento acumulado", () => {
  const result = calculate({ previousSnapshotDateKey: "2026-08-12", totalXp: 999n, currentStreak: 4 });
  assert.deepEqual(result, { active: false, metricsIncreased: false, nextStreak: 0 });
});
