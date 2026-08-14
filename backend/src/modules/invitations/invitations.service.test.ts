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

test("consulta administrativa conta e lista somente convidados ativos", async () => {
  const invitees = [
    { id: "guest-pending", name: "pending", status: "pending_verification" },
    { id: "guest-active", name: "active", status: "active" }
  ];
  const restore = stub(prisma.invitationCode, "findMany", (async (query: {
    where: unknown;
    include: { invitations: { where: unknown } };
  }) => {
    assert.deepEqual(query.where, { invitations: { some: { invited: { status: "active" } } } });
    assert.deepEqual(query.include.invitations.where, { invited: { status: "active" } });
    const visible = invitees.filter((invited) => invited.status === "active");
    return visible.length === 0 ? [] : [{
      inviter: { id: "owner-1", name: "GX" },
      invitations: visible.map((invited) => ({
        invited: { id: invited.id, name: invited.name },
        snapshots: [{ characterName: "Heroi" }],
        currentStreak: 5,
        validatedAt: new Date("2026-08-14T00:00:00Z")
      }))
    }];
  }) as unknown as typeof prisma.invitationCode.findMany);
  try {
    assert.deepEqual(await invitationsService.getAdminSummary(), {
      inviters: [{
        userId: "owner-1",
        username: "GX",
        totalInvited: 1,
        invitees: [{
          userId: "guest-active",
          username: "active",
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

test("convite pendente aparece automaticamente depois que a conta fica ativa", async () => {
  const invited = { id: "guest-1", name: "player1", status: "pending_verification" };
  const restore = stub(prisma.invitationCode, "findMany", (async () => {
    if (invited.status !== "active") return [];
    return [{
      inviter: { id: "owner-1", name: "GX" },
      invitations: [{
        invited: { id: invited.id, name: invited.name },
        snapshots: [],
        currentStreak: 0,
        validatedAt: null
      }]
    }];
  }) as unknown as typeof prisma.invitationCode.findMany);

  try {
    assert.deepEqual(await invitationsService.getAdminSummary(), { inviters: [] });
    invited.status = "active";
    assert.deepEqual(await invitationsService.getAdminSummary(), {
      inviters: [{
        userId: "owner-1",
        username: "GX",
        totalInvited: 1,
        invitees: [{
          userId: "guest-1",
          username: "player1",
          characterName: null,
          currentStreak: 0,
          validated: false
        }]
      }]
    });
  } finally {
    restore();
  }
});

test("cron de atividade seleciona somente convidados ativos com conta de jogo vinculada", async () => {
  const restore = stub(prisma.invitation, "findMany", (async (query: { where: unknown }) => {
    assert.deepEqual(query.where, {
      invited: {
        status: "active",
        gameAccounts: { some: { status: "linked" } }
      }
    });
    return [];
  }) as unknown as typeof prisma.invitation.findMany);

  try {
    assert.deepEqual(await invitationsService.runDailySnapshots(new Date("2026-08-15T03:05:00Z")), {
      activityDate: "2026-08-14",
      processed: 0,
      validated: 0,
      errors: 0
    });
  } finally {
    restore();
  }
});
