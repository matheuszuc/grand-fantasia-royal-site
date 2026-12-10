import assert from "node:assert/strict";
import test from "node:test";

import {
  endOfUtcDay,
  getGameDeliverySource,
  getLegacyBattlePassDeliveryInfo,
  getGameDeliverySourceFilter,
  getPagination,
  getSaoPauloMonthRange,
  maskIpAddress,
  sanitizeAuditMetadata,
  toPagination
} from "./admin-read.utils.js";
import {
  adminGameDeliveriesQuerySchema,
  adminUsersQuerySchema
} from "./admin.schemas.js";

test("paginacao administrativa calcula offset e total de paginas", () => {
  assert.deepEqual(getPagination(3, 20), { skip: 40, take: 20 });
  assert.deepEqual(toPagination(3, 20, 45), {
    page: 3,
    pageSize: 20,
    total: 45,
    totalPages: 3
  });
});

test("intervalo mensal de Sao Paulo usa limites exclusivos corretos", () => {
  const range = getSaoPauloMonthRange(new Date("2026-07-15T12:00:00.000Z"));
  assert.equal(range.start.toISOString(), "2026-07-01T03:00:00.000Z");
  assert.equal(range.end.toISOString(), "2026-08-01T03:00:00.000Z");
});

test("data final de filtro inclui o dia civil completo", () => {
  assert.equal(
    endOfUtcDay(new Date("2026-07-15T00:00:00.000Z")).toISOString(),
    "2026-07-15T23:59:59.999Z"
  );
});

test("auditoria mascara IP e remove chaves sensiveis recursivamente", () => {
  assert.equal(maskIpAddress("192.168.10.22"), "192.168.***.***");
  assert.deepEqual(
    sanitizeAuditMetadata({
      package: "royal-100",
      token: "secret",
      nested: { confirmationCode: "123", count: 2 }
    }),
    {
      package: "royal-100",
      token: "[REDACTED]",
      nested: { confirmationCode: "[REDACTED]", count: 2 }
    }
  );
});

test("schemas administrativos convertem filtros sem aceitar parametros extras", () => {
  assert.deepEqual(
    adminUsersQuerySchema.parse({ page: "2", pageSize: "20", emailVerified: "true" }),
    { page: 2, pageSize: 20, emailVerified: true }
  );
  assert.equal(
    adminGameDeliveriesQuerySchema.parse({ source: "daily_login" }).source,
    "daily_login"
  );
  assert.equal(
    adminGameDeliveriesQuerySchema.parse({ source: "battle_pass" }).source,
    "battle_pass"
  );
  assert.equal(adminUsersQuerySchema.safeParse({ unknown: "value" }).success, false);
});

test("entregas historicas do Passe sao identificadas pela chave de idempotencia", () => {
  assert.deepEqual(getGameDeliverySourceFilter("battle_pass"), {
    idempotencyKey: { startsWith: "game-battle-pass:" }
  });
  assert.deepEqual(
    getLegacyBattlePassDeliveryInfo("game-battle-pass:season:s1:level:2:track:FREE:user:u1"),
    { level: 2, track: "FREE" }
  );
  assert.deepEqual(getLegacyBattlePassDeliveryInfo("game-daily-login:x"), { level: null, track: null });
  assert.equal(getGameDeliverySource({
    idempotencyKey: "game-battle-pass:season:s1:level:2:track:FREE:user:u1",
    rewardTierClaimId: null,
    orderId: null,
    type: "BATTLE_PASS"
  }), "battle_pass");
});
