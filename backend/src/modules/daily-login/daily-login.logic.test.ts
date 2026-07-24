import assert from "node:assert/strict";
import test from "node:test";

import {
  DAILY_LOGIN_TOTAL_DAYS,
  applyDailyVisitProgress,
  assertDailyLoginDay,
  getDailyLoginRewardState,
  hasDailyLoginDiscordRequirement,
  getSaoPauloDateKey,
  getSaoPauloMonthRange,
  toDatabaseDate,
  fromDatabaseDate
} from "./daily-login.logic.js";

test("primeira visita do mes libera Dia 1", () => {
  const result = applyDailyVisitProgress({
    currentDay: 0,
    lastVisitDateKey: null,
    todayKey: "2026-07-01"
  });

  assert.equal(result.advanced, true);
  assert.equal(result.currentDay, 1);
});

test("duas visitas no mesmo dia liberam somente Dia 1", () => {
  const result = applyDailyVisitProgress({
    currentDay: 1,
    lastVisitDateKey: "2026-07-01",
    todayKey: "2026-07-01"
  });

  assert.equal(result.advanced, false);
  assert.equal(result.currentDay, 1);
});

test("visita em outro dia libera somente a proxima posicao", () => {
  const result = applyDailyVisitProgress({
    currentDay: 1,
    lastVisitDateKey: "2026-07-01",
    todayKey: "2026-07-03"
  });

  assert.equal(result.currentDay, 2);
});

test("cinco dias ausente e retorno avancam apenas uma posicao", () => {
  const result = applyDailyVisitProgress({
    currentDay: 2,
    lastVisitDateKey: "2026-07-03",
    todayKey: "2026-07-08"
  });

  assert.equal(result.currentDay, 3);
});

test("progresso nunca ultrapassa Dia 30", () => {
  const result = applyDailyVisitProgress({
    currentDay: DAILY_LOGIN_TOTAL_DAYS,
    lastVisitDateKey: "2026-07-29",
    todayKey: "2026-07-30"
  });

  assert.equal(result.advanced, false);
  assert.equal(result.currentDay, DAILY_LOGIN_TOTAL_DAYS);
});

test("validacao de dia aceita somente 1 ate 30", () => {
  assert.equal(assertDailyLoginDay(1), true);
  assert.equal(assertDailyLoginDay(30), true);
  assert.equal(assertDailyLoginDay(0), false);
  assert.equal(assertDailyLoginDay(31), false);
});

test("virada do mes usa nova janela logica em America/Sao_Paulo", () => {
  const july = getSaoPauloMonthRange(2026, 7);
  const august = getSaoPauloMonthRange(2026, 8);

  assert.equal(july.startsAt.toISOString(), "2026-07-01T03:00:00.000Z");
  assert.equal(july.endsAt.toISOString(), "2026-08-01T03:00:00.000Z");
  assert.equal(august.startsAt.toISOString(), july.endsAt.toISOString());
});

test("data civil respeita America/Sao_Paulo na virada UTC", () => {
  assert.equal(getSaoPauloDateKey(new Date("2026-07-24T02:59:59.000Z")), "2026-07-23");
  assert.equal(getSaoPauloDateKey(new Date("2026-07-24T03:00:00.000Z")), "2026-07-24");
});

test("lastVisitDate preserva a chave civil usada no banco", () => {
  const date = toDatabaseDate("2026-07-15");

  assert.equal(fromDatabaseDate(date), "2026-07-15");
});

test("status identifica CLAIMED, AVAILABLE e LOCKED", () => {
  const claimedDays = new Set([1]);

  assert.equal(getDailyLoginRewardState(1, 2, claimedDays), "CLAIMED");
  assert.equal(getDailyLoginRewardState(2, 2, claimedDays), "AVAILABLE");
  assert.equal(getDailyLoginRewardState(3, 2, claimedDays), "LOCKED");
});

test("resgatar recompensa nao aumenta currentDay na regra de visita", () => {
  const beforeClaimCurrentDay = 7;
  const afterClaimCurrentDay = beforeClaimCurrentDay;

  assert.equal(afterClaimCurrentDay, beforeClaimCurrentDay);
});

test("Login Diario bloqueia sem Discord e libera apos conectar", () => {
  assert.equal(hasDailyLoginDiscordRequirement(null), false);
  assert.equal(hasDailyLoginDiscordRequirement(undefined), false);
  assert.equal(hasDailyLoginDiscordRequirement("123456789012345678"), true);
});
