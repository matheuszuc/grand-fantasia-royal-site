import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { generateOpaqueInvitationCode, invitationsService } from "./invitations.service.js";

function stub<T extends object, K extends keyof T>(target: T, key: K, implementation: T[K]) {
  const original = target[key];
  target[key] = implementation;
  return () => { target[key] = original; };
}

test("codigo de convite e opaco, aleatorio e nao contem identificador do usuario", () => {
  const first = generateOpaqueInvitationCode();
  const second = generateOpaqueInvitationCode();
  assert.match(first, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(first, second);
  assert.equal(first.includes("player-one"), false);
});

test("codigo invalido e ignorado sem quebrar cadastro normal", async () => {
  assert.equal(await invitationsService.resolveCode("invalido"), null);
  assert.equal(await invitationsService.resolveCode("!".repeat(32)), null);
});

test("consulta administrativa retorna resumo e detalhe esperados", async () => {
  const restore = stub(prisma.invitationCode, "findMany", (async () => [{
    inviter: { id: "owner-1", name: "GX" },
    invitations: [{
      invited: { id: "guest-1", name: "player1" },
      snapshots: [{ characterName: "Heroi" }],
      currentStreak: 5,
      validatedAt: new Date("2026-08-14T00:00:00Z")
    }]
  }]) as unknown as typeof prisma.invitationCode.findMany);
  try {
    assert.deepEqual(await invitationsService.getAdminSummary(), {
      inviters: [{
        userId: "owner-1",
        username: "GX",
        totalInvited: 1,
        invitees: [{
          userId: "guest-1",
          username: "player1",
          characterName: "Heroi",
          currentStreak: 5,
          validated: true
        }]
      }]
    });
  } finally {
    restore();
  }
});
