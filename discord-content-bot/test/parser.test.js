import assert from "node:assert/strict";
import test from "node:test";

import { extractYouTubeUrl, parseDelete, parseMessage } from "../src/parser.js";

const base = {
  id: "123456789012345678",
  guildId: "223456789012345678",
  channelId: "323456789012345678",
  createdTimestamp: Date.parse("2026-08-16T12:00:00.000Z"),
  content: "",
  embeds: []
};

test("extrai URLs youtube.com e youtu.be sem pontuacao final", () => {
  assert.equal(extractYouTubeUrl("Veja https://youtu.be/abcdefghijk!"), "https://youtu.be/abcdefghijk");
  assert.equal(extractYouTubeUrl("Novo: https://www.youtube.com/watch?v=abcdefghijk&t=2s"), "https://www.youtube.com/watch?v=abcdefghijk&t=2s");
});

test("converte embed de anuncio no contrato do webhook", () => {
  const payload = parseMessage({ ...base, embeds: [{ title: "Atualizacao", description: "Conteudo completo", image: { url: "https://cdn.example/news.png" } }] }, { contentType: "news", category: "anuncio", language: "pt-BR" });
  assert.deepEqual(payload, {
    action: "upsert", contentType: "news", discordMessageId: base.id,
    discordMessageUrl: `https://discord.com/channels/${base.guildId}/${base.channelId}/${base.id}`,
    publishedAt: "2026-08-16T12:00:00.000Z", category: "anuncio", language: "pt-BR",
    title: "Atualizacao", description: "Conteudo completo", imageUrl: "https://cdn.example/news.png"
  });
});

test("converte mensagem de video e preserva texto ao redor", () => {
  const payload = parseMessage({ ...base, content: "Assista ao trailer https://youtu.be/abcdefghijk" }, { contentType: "video", category: null, language: null });
  assert.equal(payload.youtubeUrl, "https://youtu.be/abcdefghijk");
  assert.equal(payload.description, "Assista ao trailer");
});

test("ignora formatos sem embed ou sem YouTube e cria evento de delete", () => {
  assert.equal(parseMessage(base, { contentType: "news", category: "evento", language: "fr" }), null);
  assert.equal(parseMessage(base, { contentType: "video", category: null, language: null }), null);
  assert.deepEqual(parseDelete(base, { contentType: "video" }), { action: "delete", contentType: "video", discordMessageId: base.id });
});
