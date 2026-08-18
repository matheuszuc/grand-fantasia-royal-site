import test from "node:test";
import assert from "node:assert/strict";
import { expectedSnapshotDate, getFirstMondayOfMonth, isSnapshotEve } from "./ranking-season-calendar.js";

test("primeira segunda e o dia 1 quando o mes comeca em uma segunda", () => {
  assert.equal(getFirstMondayOfMonth(new Date(2024, 0, 20)).getDate(), 1);
});

test("primeira segunda ocorre depois do dia 1 quando o mes comeca em outro dia", () => {
  assert.equal(getFirstMondayOfMonth(new Date(2024, 5, 20)).getDate(), 3);
});

test("domingo anterior pode pertencer ao mes anterior", () => {
  const reset = new Date(2024, 0, 1);
  assert.equal(expectedSnapshotDate(reset).toISOString().slice(0, 10), "2023-12-31");
  assert.equal(isSnapshotEve(new Date(2023, 11, 31)), true);
});
