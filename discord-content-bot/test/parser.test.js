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
  const payload = parseMessage({ ...base, content: "Titulo alternativo\nTexto alternativo", embeds: [{ title: "Atualizacao", description: "Conteudo completo", image: { url: "https://cdn.discordapp.com/news.png" } }] }, { contentType: "news", category: "anuncio", language: "pt-BR" });
  assert.deepEqual(payload, {
    action: "upsert", contentType: "news", discordMessageId: base.id,
    discordMessageUrl: `https://discord.com/channels/${base.guildId}/${base.channelId}/${base.id}`,
    publishedAt: "2026-08-16T12:00:00.000Z", category: "anuncio", language: "pt-BR",
    title: "Atualizacao", description: "Conteudo completo", imageUrl: "https://cdn.discordapp.com/news.png"
  });
});

test("converte anuncio de texto simples com emojis e markdown", () => {
  const content = [
    "🎉 **BETA ROYAL** 🎉",
    "",
    "Preparem-se para uma nova jornada em Saphael!",
    "**O beta começa nesta sexta-feira.**"
  ].join("\n");
  const payload = parseMessage(
    { ...base, content },
    { contentType: "news", category: "anuncio", language: "pt-BR" }
  );

  assert.equal(payload.title, "BETA ROYAL");
  assert.equal(payload.description, "Preparem-se para uma nova jornada em Saphael!\n**O beta começa nesta sexta-feira.**");
  assert.equal(payload.imageUrl, null);
});

test("limita titulo de texto simples e aceita mensagem de uma linha", () => {
  const longTitle = `📢 **${"Atualizacao ".repeat(20)}**`;
  const payload = parseMessage(
    { ...base, content: longTitle, embeds: [{ thumbnail: { url: "https://cdn.example/thumb.png" } }] },
    { contentType: "news", category: "evento", language: "pt-BR" }
  );

  assert.equal(Array.from(payload.title).length, 100);
  assert.match(payload.title, /\.\.\.$/);
  assert.equal(payload.description, payload.title);
  assert.equal(payload.imageUrl, null);
});

test("converte mensagem de video e preserva texto ao redor", () => {
  const payload = parseMessage({ ...base, content: "Assista ao trailer https://youtu.be/abcdefghijk" }, { contentType: "video", category: null, language: null });
  assert.equal(payload.youtubeUrl, "https://youtu.be/abcdefghijk");
  assert.equal(payload.description, "Assista ao trailer");
});

test("ignora anuncio vazio ou so com emojis e pontuacao, e video sem YouTube", () => {
  assert.equal(parseMessage(base, { contentType: "news", category: "evento", language: "fr" }), null);
  assert.equal(parseMessage({ ...base, content: "🎉 !!!\n✨ ---" }, { contentType: "news", category: "evento", language: "fr" }), null);
  assert.equal(parseMessage(base, { contentType: "video", category: null, language: null }), null);
  assert.deepEqual(parseDelete(base, { contentType: "video" }), { action: "delete", contentType: "video", discordMessageId: base.id });
});

test("usa o proxy do Discord ou omite a imagem sem perder a noticia", () => {
  const channel = { contentType: "news", category: "anuncio", language: "pt-BR" };
  const image = { url: "https://external.example/banner.png", proxyURL: "https://media.discordapp.net/banner.png" };
  const message = { ...base, content: "Atualizacao", embeds: [{ image }] };
  assert.equal(parseMessage(message, channel).imageUrl, image.proxyURL);
  image.proxyURL = "https://media.discordapp.net.evil.example/test";
  assert.equal(parseMessage(message, channel).imageUrl, null);
});

test("normaliza Shorts, live e mobile sem deixar a URL original na descricao", () => {
  for (const url of ["https://youtube.com/shorts/abcdefghijk", "https://www.youtube.com/live/abcdefghijk?si=123",
    "https://m.youtube.com/watch?v=abcdefghijk", "http://youtu.be/abcdefghijk"]) {
    const data = parseMessage({ ...base, content: "Trailer " + url }, { contentType: "video" });
    assert.equal(data.youtubeUrl, "https://www.youtube.com/watch?v=abcdefghijk");
    assert.equal(data.description, "Trailer");
  }
});

test("um ID incompleto nao gera exclusao em edicoes", () => {
  assert.throws(() => parseMessage({ ...base, content: "https://youtu.be/abcdef" },
    { contentType: "video" }), /URL de video invalida/);
});
