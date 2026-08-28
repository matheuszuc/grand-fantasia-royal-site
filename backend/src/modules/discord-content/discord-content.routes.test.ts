import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";

const SECRET = "discord-content-test-secret-123";
const auth = { authorization: `Bearer ${SECRET}`, "content-type": "application/json" };
const newsPayload = {
  action: "upsert", contentType: "news", discordMessageId: "123456789012345678",
  category: "anuncio", language: "pt-BR", title: "Manutencao", description: "Detalhes da manutencao",
  imageUrl: "https://cdn.discordapp.com/attachments/1/image.png",
  discordMessageUrl: "https://discord.com/channels/223456789012345678/323456789012345678/123456789012345678",
  publishedAt: "2026-08-16T12:00:00.000Z"
};

const originalSecret = env.DISCORD_CONTENT_WEBHOOK_SECRET;
afterEach(() => {
  (env as { DISCORD_CONTENT_WEBHOOK_SECRET?: string }).DISCORD_CONTENT_WEBHOOK_SECRET = originalSecret;
});

function stubPrismaMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => { target[method] = original; };
}

test("webhook rejeita segredo ausente ou incorreto", async () => {
  (env as { DISCORD_CONTENT_WEBHOOK_SECRET?: string }).DISCORD_CONTENT_WEBHOOK_SECRET = SECRET;
  const app = await buildApp();
  try {
    const missing = await app.inject({ method: "POST", url: "/webhooks/discord-content", payload: newsPayload });
    const wrong = await app.inject({ method: "POST", url: "/webhooks/discord-content", headers: { ...auth, authorization: "Bearer segredo-incorreto-longo" }, payload: newsPayload });
    assert.equal(missing.statusCode, 401);
    assert.equal(wrong.statusCode, 401);
  } finally { await app.close(); }
});

test("webhook cria ou atualiza noticia pela mensagem do Discord", async () => {
  (env as { DISCORD_CONTENT_WEBHOOK_SECRET?: string }).DISCORD_CONTENT_WEBHOOK_SECRET = SECRET;
  let received: unknown;
  const restore = stubPrismaMethod(prisma.discordNews, "upsert", (async (args: unknown) => { received = args; return { id: "00000000-0000-0000-0000-000000000001" } as never; }) as typeof prisma.discordNews.upsert);
  const app = await buildApp();
  try {
    const response = await app.inject({ method: "POST", url: "/webhooks/discord-content", headers: auth, payload: newsPayload });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().applied, true);
    assert.equal((received as { where: { discordMessageId: string } }).where.discordMessageId, newsPayload.discordMessageId);
  } finally { await app.close(); restore(); }
});

test("webhook remove item existente", async () => {
  (env as { DISCORD_CONTENT_WEBHOOK_SECRET?: string }).DISCORD_CONTENT_WEBHOOK_SECRET = SECRET;
  const restore = stubPrismaMethod(prisma.discordVideo, "deleteMany", (async () => ({ count: 1 }) as never) as typeof prisma.discordVideo.deleteMany);
  const app = await buildApp();
  try {
    const response = await app.inject({ method: "POST", url: "/webhooks/discord-content", headers: auth, payload: { action: "delete", contentType: "video", discordMessageId: newsPayload.discordMessageId } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { applied: true, action: "delete" });
  } finally { await app.close(); restore(); }
});

test("GET /noticias filtra idioma/categoria e pagina em ordem decrescente", async () => {
  let findArgs: unknown;
  const restoreFind = stubPrismaMethod(prisma.discordNews, "findMany", (async (args: unknown) => { findArgs = args; return [{ id: "news-1", title: "Evento" }] as never; }) as typeof prisma.discordNews.findMany);
  const restoreCount = stubPrismaMethod(prisma.discordNews, "count", (async () => 7) as typeof prisma.discordNews.count);
  const app = await buildApp();
  try {
    const response = await app.inject({ method: "GET", url: "/noticias?idioma=es&categoria=evento&page=2&limit=3" });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().pagination.totalPages, 3);
    assert.deepEqual((findArgs as { where: unknown; skip: number; take: number }).where, { language: "es", category: "evento" });
    assert.equal((findArgs as { skip: number }).skip, 3);
    assert.equal((findArgs as { take: number }).take, 3);
  } finally { await app.close(); restoreFind(); restoreCount(); }
});

test("GET /videos pagina resultados", async () => {
  const restoreFind = stubPrismaMethod(prisma.discordVideo, "findMany", (async () => [] as never) as typeof prisma.discordVideo.findMany);
  const restoreCount = stubPrismaMethod(prisma.discordVideo, "count", (async () => 0) as typeof prisma.discordVideo.count);
  const app = await buildApp();
  try {
    const response = await app.inject({ method: "GET", url: "/videos?page=1&limit=5" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { items: [], pagination: { page: 1, limit: 5, total: 0, totalPages: 0 } });
  } finally { await app.close(); restoreFind(); restoreCount(); }
});
