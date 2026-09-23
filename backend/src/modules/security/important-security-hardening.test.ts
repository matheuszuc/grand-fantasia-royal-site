import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { mock } from "node:test";

import { env, isStrongAdminConfirmationCode } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { rankingSeasonService } from "../ranking/ranking-season.service.js";
import { UsersRepository } from "../users/users.repository.js";
import { RecaptchaFallbackService } from "./recaptcha-fallback.service.js";
import { SecurityEventsService } from "./security-events.service.js";
import { securityEventsService } from "./security-events.service.js";
import { securityReportRepository } from "./security-report.repository.js";
import { SecurityReportService } from "./security-report.service.js";
import { tokenService } from "./token.service.js";

test("README exige ACL restrita e TLS GF fora de rede privada", async () => {
  const readme = await readFile(new URL("../../../../README.md", import.meta.url), "utf8");
  assert.match(readme, /chmod 600 \.env backend\/\.env/);
  assert.match(readme, /icacls \.env \/inheritance:r/);
  assert.match(readme, /GF_DB_SSL=false.*rede privada/s);
  assert.match(readme, /rede pública.*GF_DB_SSL=true/s);
});

test("codigo administrativo forte exige 20 caracteres, numero e especial", () => {
  assert.equal(isStrongAdminConfirmationCode("SomenteLetrasMuitoLongas"), false);
  assert.equal(isStrongAdminConfirmationCode("ComNumero1234567890123"), false);
  assert.equal(isStrongAdminConfirmationCode("Forte-Administrativo-2026!"), true);
});

test("fallback reCAPTCHA incrementa tentativa por UPDATE atomico com RETURNING", async () => {
  const service = new RecaptchaFallbackService();
  const originalFind = prisma.recaptchaFallbackChallenge.findUnique;
  const originalRaw = prisma.$queryRaw;
  const originalRecord = securityEventsService.record;
  prisma.recaptchaFallbackChallenge.findUnique = (async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    challengeTokenHash: tokenService.hashToken("token"),
    codeHash: tokenService.hashShortCode("111111"), purpose: "login", email: "a@b.com",
    payload: { purpose: "login", userId: "u" }, score: 0.2, status: "pending",
    expiresAt: new Date(Date.now() + 60_000), attempts: 4, ipHash: null,
    userAgentHash: null, createdAt: new Date()
  }) as never) as typeof prisma.recaptchaFallbackChallenge.findUnique;
  let rawSql: TemplateStringsArray | undefined;
  prisma.$queryRaw = (async (sql: TemplateStringsArray) => {
    rawSql = sql; return [{ attempts: 5, status: "consumed" }] as never;
  }) as typeof prisma.$queryRaw;
  securityEventsService.record = async () => undefined;
  try {
    await assert.rejects(() => service.verifyChallenge("token", "222222", "login"));
    const sql = rawSql!.join("?");
    assert.match(sql, /attempts" = "attempts" \+ 1/);
    assert.match(sql, /RETURNING "attempts", "status"/);
  } finally {
    prisma.recaptchaFallbackChallenge.findUnique = originalFind;
    prisma.$queryRaw = originalRaw;
    securityEventsService.record = originalRecord;
  }
});

test("persistencia de rejeicoes para no limite do bucket", async () => {
  const service = new SecurityEventsService();
  const originalCreate = prisma.securityEvent.create;
  const originalRaw = prisma.$queryRaw;
  let createCalls = 0;
  prisma.securityEvent.create = (async () => { createCalls += 1; return {} as never; }) as unknown as typeof prisma.securityEvent.create;
  prisma.$queryRaw = (async () => [] as never) as typeof prisma.$queryRaw;
  try {
    await service.record({ eventType: "FORBIDDEN_ORIGIN", ip: "203.0.113.10" });
    assert.equal(createCalls, 0);
  } finally { prisma.securityEvent.create = originalCreate; prisma.$queryRaw = originalRaw; }
});

test("relatorio diario percorre paginas sem carregar o dia inteiro", async () => {
  const previousSize = env.SECURITY_REPORT_PAGE_SIZE;
  env.SECURITY_REPORT_PAGE_SIZE = 2;
  const row = (id: string, eventType: string) => ({
    id, eventType, userId: null, ipHash: "ip", userAgent: null,
    createdAt: new Date(`2026-08-01T${id === "a" ? "04" : id === "b" ? "05" : "06"}:00:00Z`), user: null
  });
  const pages = [[row("a", "LOGIN_FAILED"), row("b", "LOGIN_SUCCESS")], [row("c", "LOGIN_SUCCESS")]];
  const findPage = mock.method(securityReportRepository, "findEventsPage", async () => pages.shift() ?? []);
  try {
    const report = await new SecurityReportService().getDailyReport("2026-08-01");
    assert.equal(findPage.mock.callCount(), 2);
    assert.equal(report.summary.totalEvents, 3);
    assert.equal(report.successfulLogins.total, 2);
  } finally { env.SECURITY_REPORT_PAGE_SIZE = previousSize; mock.restoreAll(); }
});

test("reset automatico falha fechado quando snapshot esperado nao existe", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  mock.method(gfDatabaseService, "isConfigured", () => true);
  const characters = mock.method(gfDatabaseService, "getActiveRankingCharacters", async () => []);
  const originalFind = prisma.rankingSeasonHistory.findFirst;
  prisma.rankingSeasonHistory.findFirst = (async () => null) as typeof prisma.rankingSeasonHistory.findFirst;
  try {
    await assert.rejects(
      () => rankingSeasonService.resetRankingBaseline({ source: "automatic", now: new Date("2026-08-03T03:05:00Z") }),
      /Snapshot final/
    );
    assert.equal(characters.mock.callCount(), 0);
  } finally { env.GAME_DELIVERY_ENABLED = previousEnabled; prisma.rankingSeasonHistory.findFirst = originalFind; mock.restoreAll(); }
});

test("API keys novas expiram, legadas sem expiracao continuam validas e podem ser renovadas", async () => {
  let createdData: Record<string, unknown> | undefined;
  const originalUserFind = prisma.user.findUnique;
  const originalCreate = prisma.adminApiKey.create;
  const originalFindFirst = prisma.adminApiKey.findFirst;
  const originalKeyFind = prisma.adminApiKey.findUnique;
  const originalUpdate = prisma.adminApiKey.update;
  prisma.user.findUnique = (async () => ({ role: "ADMIN", status: "active" }) as never) as unknown as typeof prisma.user.findUnique;
  prisma.adminApiKey.create = (async (args: { data: Record<string, unknown> }) => {
    createdData = args.data; return { ...args.data, id: "key", createdAt: new Date() } as never;
  }) as unknown as typeof prisma.adminApiKey.create;
  let activeWhere: unknown;
  prisma.adminApiKey.findFirst = (async (args: { where: unknown }) => { activeWhere = args.where; return null; }) as unknown as typeof prisma.adminApiKey.findFirst;
  prisma.adminApiKey.findUnique = (async () => ({ id: "legacy", revokedAt: null, expiresAt: null }) as never) as unknown as typeof prisma.adminApiKey.findUnique;
  let updateCalls = 0;
  prisma.adminApiKey.update = (async (args: { data: { expiresAt: Date } }) => { updateCalls += 1; return { id: "legacy", ...args.data } as never; }) as unknown as typeof prisma.adminApiKey.update;
  try {
    await adminApiKeyService.createKey({ userId: "u", label: "l", scope: "*", createdByUserId: "i" });
    assert.ok(createdData?.expiresAt instanceof Date);
    await adminApiKeyService.findActiveBySecret("secret");
    assert.match(JSON.stringify(activeWhere), /"expiresAt":null/);
    assert.ok(await adminApiKeyService.renew("legacy", 30));
    assert.equal(updateCalls, 1);
  } finally {
    prisma.user.findUnique = originalUserFind; prisma.adminApiKey.create = originalCreate;
    prisma.adminApiKey.findFirst = originalFindFirst; prisma.adminApiKey.findUnique = originalKeyFind;
    prisma.adminApiKey.update = originalUpdate;
  }
});

test("falha apos janela de throttle vencida reinicia o contador em um", async () => {
  const repository = new UsersRepository();
  const update = mock.fn(async (args: { data: unknown }) => args.data);
  const originalTransaction = prisma.$transaction;
  prisma.$transaction = (async (callback: (tx: unknown) => unknown) => callback({
    $executeRaw: async () => 1,
    user: {
      findUniqueOrThrow: async () => ({ failedLoginCount: 5, lockedUntil: null, lastFailedLoginAt: new Date(Date.now() - 16 * 60_000) }),
      update
    }
  }) as never) as unknown as typeof prisma.$transaction;
  try {
    const result = await repository.incrementLoginFailureAtomic("00000000-0000-4000-8000-000000000001", 5, 15) as unknown as { failedLoginCount: number; lockedUntil: Date | null };
    assert.equal(result.failedLoginCount, 1);
    assert.equal(result.lockedUntil, null);
  } finally { prisma.$transaction = originalTransaction; mock.restoreAll(); }
});

test("throttle de login cresce entre falhas proximas sem lockout longo fixo", async () => {
  const repository = new UsersRepository();
  const update = mock.fn(async (args: { data: unknown }) => args.data);
  const originalTransaction = prisma.$transaction;
  prisma.$transaction = (async (callback: (tx: unknown) => unknown) => callback({
    $executeRaw: async () => 1,
    user: {
      findUniqueOrThrow: async () => ({ failedLoginCount: 5, lockedUntil: null, lastFailedLoginAt: new Date() }),
      update
    }
  }) as never) as unknown as typeof prisma.$transaction;
  try {
    const result = await repository.incrementLoginFailureAtomic("00000000-0000-4000-8000-000000000001", 5, 15, 2) as unknown as { failedLoginCount: number; lockedUntil: Date | null };
    assert.equal(result.failedLoginCount, 6);
    assert.ok(result.lockedUntil && result.lockedUntil.getTime() - Date.now() <= 4_100);
    assert.ok(result.lockedUntil && result.lockedUntil.getTime() - Date.now() >= 3_500);
  } finally { prisma.$transaction = originalTransaction; mock.restoreAll(); }
});

test("leitura publica do ranking nao reancora nem grava baseline", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  mock.method(gfDatabaseService, "isConfigured", () => true);
  mock.method(gfDatabaseService, "getActiveRankingCharacters", async () => [{
    character_id: 1, player_name: "Alpha", player_class: 1,
    join_count: 1, win_count: 1, lose_count: 0, mvp_count: 0
  }]);
  const originalFindMany = prisma.rankingSeasonBaseline.findMany;
  const originalTransaction = prisma.$transaction;
  let transactionCalls = 0;
  prisma.rankingSeasonBaseline.findMany = (async () => [{
    characterId: 1, winCount: 5, loseCount: 0, mvpCount: 0, quitCount: 0,
    seasonStartedAt: new Date(), createdAt: new Date(), updatedAt: new Date()
  }] as never) as typeof prisma.rankingSeasonBaseline.findMany;
  prisma.$transaction = (async () => { transactionCalls += 1; return []; }) as typeof prisma.$transaction;
  try {
    await rankingSeasonService.getRanking(undefined);
    assert.equal(transactionCalls, 0);
  } finally {
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    prisma.rankingSeasonBaseline.findMany = originalFindMany;
    prisma.$transaction = originalTransaction;
    mock.restoreAll();
  }
});
