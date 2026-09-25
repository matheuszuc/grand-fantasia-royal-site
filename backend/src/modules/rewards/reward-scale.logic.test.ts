import assert from "node:assert/strict";
import test from "node:test";

import {
  activeRewardUsersQuerySchema,
  replaceRewardScaleConfigBodySchema,
  resetRewardScaleBodySchema,
  resetRewardScaleUserBodySchema
} from "../admin/admin.schemas.js";
import { resolveRewardScaleOptionForClaim } from "./reward-scale.logic.js";

const optionA = { id: "11111111-1111-4111-8111-111111111111", optionKey: "A", isActive: true };
const optionB = { id: "22222222-2222-4222-8222-222222222222", optionKey: "B", isActive: true };

test("rank com uma opcao resolve automaticamente a opcao ativa", () => {
  const result = resolveRewardScaleOptionForClaim([
    { id: "00000000-0000-4000-8000-000000000001", optionKey: "DEFAULT", isActive: true }
  ]);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.option.optionKey, "DEFAULT");
  }
});

test("rank com duas opcoes exige escolha explicita", () => {
  const result = resolveRewardScaleOptionForClaim([optionA, optionB]);

  assert.deepEqual(result, { ok: false, reason: "OPTION_REQUIRED" });
});

test("opcao A e opcao B podem ser resolvidas separadamente", () => {
  const resultA = resolveRewardScaleOptionForClaim([optionA, optionB], { optionKey: "A" });
  const resultB = resolveRewardScaleOptionForClaim([optionA, optionB], { optionKey: "B" });

  assert.equal(resultA.ok, true);
  assert.equal(resultB.ok, true);
  if (resultA.ok && resultB.ok) {
    assert.equal(resultA.option.optionKey, "A");
    assert.equal(resultB.option.optionKey, "B");
  }
});

test("opcao de outro rank e rejeitada", () => {
  const result = resolveRewardScaleOptionForClaim([optionA], { rewardOptionId: optionB.id });

  assert.deepEqual(result, { ok: false, reason: "OPTION_NOT_FOUND" });
});

test("opcoes inativas nao podem ser resgatadas", () => {
  const result = resolveRewardScaleOptionForClaim([
    { ...optionA, isActive: false }
  ], { optionKey: "A" });

  assert.deepEqual(result, { ok: false, reason: "OPTION_INACTIVE" });
});

test("schema admin exige confirmationCode e aceita config simples por rankKey", () => {
  const parsed = replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        rankKey: "rank_1",
        mode: "SINGLE",
        options: [
          {
            optionKey: "A",
            label: "Opcao A",
            boxItemId: 60045,
            active: true,
            order: 1
          }
        ]
      },
      {
        rankKey: "rank_2",
        mode: "CHOICE",
        options: [
          {
            optionKey: "B",
            label: "Opcao B",
            boxItemId: 60117,
            active: true,
            order: 2
          },
          {
            optionKey: "A",
            label: "Opcao A",
            boxItemId: 60046,
            active: true,
            order: 1
          }
        ]
      }
    ]
  });

  assert.equal(parsed.tiers[0]?.rankKey, "rank_1");
  assert.equal(parsed.tiers[0]?.options.length, 1);
  assert.equal(parsed.tiers[1]?.mode, "CHOICE");
});

test("schema admin aceita configurar sete ranks incluindo rank_7", () => {
  const parsed = replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: Array.from({ length: 7 }, (_, index) => ({
      rankKey: `rank_${index + 1}`,
      mode: "SINGLE",
      options: [{ optionKey: "A", label: "Opcao A", boxItemId: index === 6 ? 62572 : 60117 + index, active: true }]
    }))
  });
  assert.equal(parsed.tiers.length, 7);
  assert.equal(parsed.tiers[6]?.rankKey, "rank_7");
});

test("schema active-users aceita pageSize minimo 1 e filtros da Tool", () => {
  const parsed = activeRewardUsersQuerySchema.parse({
    page: "1",
    pageSize: "1",
    search: "usuario",
    rank: "rank_3",
    minPoints: "3000",
    maxPoints: "12000",
    pendingReward: "true",
    sortBy: "points",
    sortDirection: "asc"
  });

  assert.equal(parsed.pageSize, 1);
  assert.equal(parsed.pendingReward, true);
  assert.equal(parsed.sortBy, "points");
});

test("schema active-users rejeita intervalo de pontos invertido", () => {
  assert.throws(() => activeRewardUsersQuerySchema.parse({
    minPoints: "12000",
    maxPoints: "3000"
  }));
});

test("schema reset individual aceita userId ou gameLogin, mas exige um identificador", () => {
  const byUserId = resetRewardScaleUserBodySchema.parse({
    userId: "11111111-1111-4111-8111-111111111111",
    confirmationCode: "CONFIRMAR",
    reason: "Reset administrativo"
  });
  const byGameLogin = resetRewardScaleUserBodySchema.parse({
    gameLogin: "conta-gf",
    confirmationCode: "CONFIRMAR"
  });

  assert.equal(byUserId.userId, "11111111-1111-4111-8111-111111111111");
  assert.equal(byGameLogin.gameLogin, "conta-gf");
  assert.throws(() => resetRewardScaleUserBodySchema.parse({
    confirmationCode: "CONFIRMAR"
  }));
});

test("schema reset geral aceita confirmationText e reason", () => {
  const parsed = resetRewardScaleBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    confirmationText: "RESETAR TODAS",
    reason: "Inicio de novo ciclo"
  });

  assert.equal(parsed.confirmationText, "RESETAR TODAS");
});

test("schema admin rejeita optionKey duplicado no mesmo rank", () => {
  assert.throws(() => replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        rankKey: "rank_2",
        mode: "CHOICE",
        options: [
          { optionKey: "A", label: "Opcao A", boxItemId: 60045, active: true, order: 1 },
          { optionKey: "a", label: "Opcao A2", boxItemId: 60046, active: true, order: 2 }
        ]
      }
    ]
  }));
});

test("schema admin rejeita tierId e conteudo interno no payload", () => {
  assert.throws(() => replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        rankKey: "rank_1",
        tierId: "33333333-3333-4333-8333-333333333333",
        mode: "SINGLE",
        options: [
          {
            optionKey: "A",
            label: "Opcao A",
            boxItemId: 60045,
            active: true,
            contents: [{ itemId: 12345, quantity: 1, displayOrder: 1 }]
          }
        ]
      }
    ]
  }));
});

test("schema admin rejeita SINGLE com duas opcoes", () => {
  assert.throws(() => replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        rankKey: "rank_1",
        mode: "SINGLE",
        options: [
          { optionKey: "A", label: "Opcao A", boxItemId: 60045, active: true },
          { optionKey: "B", label: "Opcao B", boxItemId: 60117, active: true }
        ]
      }
    ]
  }));
});

test("schema admin rejeita CHOICE sem B", () => {
  assert.throws(() => replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        rankKey: "rank_2",
        mode: "CHOICE",
        options: [
          { optionKey: "A", label: "Opcao A", boxItemId: 60046, active: true }
        ]
      }
    ]
  }));
});

test("schema admin rejeita rankKey duplicado e boxItemId invalido", () => {
  assert.throws(() => replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        rankKey: "rank_1",
        mode: "SINGLE",
        options: [{ optionKey: "A", label: "Opcao A", boxItemId: 60045, active: true }]
      },
      {
        rankKey: "rank_1",
        mode: "SINGLE",
        options: [{ optionKey: "A", label: "Opcao A", boxItemId: 0, active: true }]
      }
    ]
  }));
});
