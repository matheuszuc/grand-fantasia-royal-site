import assert from "node:assert/strict";
import test from "node:test";

import { replaceRewardScaleConfigBodySchema } from "../admin/admin.schemas.js";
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
  const resultA = resolveRewardScaleOptionForClaim([optionA, optionB], optionA.id);
  const resultB = resolveRewardScaleOptionForClaim([optionA, optionB], optionB.id);

  assert.equal(resultA.ok, true);
  assert.equal(resultB.ok, true);
  if (resultA.ok && resultB.ok) {
    assert.equal(resultA.option.optionKey, "A");
    assert.equal(resultB.option.optionKey, "B");
  }
});

test("opcao de outro rank e rejeitada", () => {
  const result = resolveRewardScaleOptionForClaim([optionA], optionB.id);

  assert.deepEqual(result, { ok: false, reason: "OPTION_NOT_FOUND" });
});

test("opcoes inativas nao podem ser resgatadas", () => {
  const result = resolveRewardScaleOptionForClaim([
    { ...optionA, isActive: false }
  ], optionA.id);

  assert.deepEqual(result, { ok: false, reason: "NO_ACTIVE_OPTIONS" });
});

test("schema admin exige confirmationCode e aceita conteudo bulk transacional", () => {
  const parsed = replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        tierId: "33333333-3333-4333-8333-333333333333",
        options: [
          {
            optionKey: "A",
            label: "Opcao A",
            boxItemId: 60045,
            isActive: true,
            displayOrder: 1,
            contents: [
              { itemId: 12345, quantity: 1, displayOrder: 1 },
              { itemId: 23456, quantity: 3, displayOrder: 2 }
            ]
          },
          {
            optionKey: "B",
            label: "Opcao B",
            boxItemId: 60046,
            isActive: true,
            displayOrder: 2,
            contents: []
          }
        ]
      }
    ]
  });

  assert.equal(parsed.tiers[0]?.options.length, 2);
});

test("schema admin rejeita optionKey duplicado no mesmo rank", () => {
  assert.throws(() => replaceRewardScaleConfigBodySchema.parse({
    confirmationCode: "CONFIRMAR",
    tiers: [
      {
        tierId: "33333333-3333-4333-8333-333333333333",
        options: [
          { optionKey: "A", label: "Opcao A", boxItemId: 60045, isActive: true, displayOrder: 1, contents: [] },
          { optionKey: "a", label: "Opcao A2", boxItemId: 60046, isActive: true, displayOrder: 2, contents: [] }
        ]
      }
    ]
  }));
});
