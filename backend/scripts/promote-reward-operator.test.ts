import assert from "node:assert/strict";
import test from "node:test";

import { promoteRewardOperator } from "./promote-reward-operator.js";
import { prisma } from "../src/database/prisma.js";

test("promocao normaliza email e altera somente a role de USER ativo", async () => {
  const calls: unknown[] = [];
  const db = { user: {
    findUnique: async (input: unknown) => {
      calls.push(input);
      return { id: "user-1", role: "USER", status: "active" };
    },
    updateMany: async (input: unknown) => {
      calls.push(input);
      return { count: 1 };
    }
  } } as unknown as Pick<typeof prisma, "user">;
  assert.equal(await promoteRewardOperator("  Test@Example.COM  ", db), "promoted");
  assert.deepEqual(calls[0], { where: { emailNormalized: "test@example.com" }, select: { id: true, role: true, status: true } });
  assert.deepEqual(calls[1], { where: { id: "user-1", role: "USER", status: "active" }, data: { role: "REWARD_OPERATOR" } });
});

test("promocao rejeita conta ausente e ADMIN, e e idempotente para operador", async () => {
  for (const [role, expected] of [[null, "Conta nao encontrada"], ["ADMIN", "Conta ADMIN nao pode"], ["REWARD_OPERATOR", null]] as const) {
    let updates = 0;
    const db = { user: {
      findUnique: async () => role ? { id: "user-1", role, status: "active" } : null,
      updateMany: async () => { updates++; return { count: 1 }; }
    } } as unknown as Pick<typeof prisma, "user">;
    if (expected) await assert.rejects(promoteRewardOperator("test@example.com", db), new RegExp(expected));
    else assert.equal(await promoteRewardOperator("test@example.com", db), "already_operator");
    assert.equal(updates, 0);
  }
});
