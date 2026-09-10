const YOUTUBE_URL = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|live\/)|youtu\.be\/)[\w-]{6,}(?:[^\s<]*)?/i;
const PLAIN_TEXT_TITLE_MAX_LENGTH = 100;
const PLAIN_TEXT_DESCRIPTION_MAX_LENGTH = 20_000;

function truncate(value, maxLength) {
  const characters = Array.from(value);
  if (characters.length <= maxLength) return value;
  return `${characters.slice(0, maxLength - 3).join("").trimEnd()}...`;
}

function plainTextTitle(value) {
  const withoutMarkdown = value
    .replace(/^#{1,6}\s*/, "")
    .replace(/[\\`*_~|>]/g, "")
    .replace(/\[([^\]]+)\]\([^\s)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const withoutDecorations = withoutMarkdown
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[^\p{L}\p{N}]+$/u, "")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(withoutDecorations)) return null;
  return truncate(withoutDecorations, PLAIN_TEXT_TITLE_MAX_LENGTH);
}

function parsePlainTextContent(content = "") {
  const lines = content.split(/\r?\n/);
  const titleLineIndex = lines.findIndex((line) => plainTextTitle(line));
  if (titleLineIndex === -1) return null;

  const title = plainTextTitle(lines[titleLineIndex]);
  const remainingContent = lines.slice(titleLineIndex + 1).join("\n").trim();
  const description = /[\p{L}\p{N}]/u.test(remainingContent)
    ? remainingContent
    : title;
  return {
    title,
    description: truncate(description, PLAIN_TEXT_DESCRIPTION_MAX_LENGTH)
  };
}

export function extractYouTubeUrl(content = "") {
  return content.match(YOUTUBE_URL)?.[0]?.replace(/[),.;!?]+$/, "") ?? null;
}

export function messageUrl(message) {
  if (!message.guildId) throw new Error("Mensagem nao pertence a um servidor Discord.");
  return `https://discord.com/channels/${message.guildId}/${message.channelId}/${message.id}`;
}

export function parseMessage(message, channelConfig) {
  const base = {
    action: "upsert",
    contentType: channelConfig.contentType,
    discordMessageId: message.id,
    discordMessageUrl: messageUrl(message),
    publishedAt: new Date(message.createdTimestamp).toISOString()
  };

  if (channelConfig.contentType === "video") {
    const youtubeUrl = extractYouTubeUrl(message.content);
    if (!youtubeUrl) return null;
    const description = message.content.replace(youtubeUrl, "").trim() || null;
    return { ...base, youtubeUrl, description };
  }

  const embed = message.embeds?.[0];
  const embedTitle = embed?.title?.trim();
  const embedDescription = embed?.description?.trim();
  const plainText = embedTitle && embedDescription ? null : parsePlainTextContent(message.content);
  const title = embedTitle && embedDescription ? embedTitle : plainText?.title;
  const description = embedTitle && embedDescription ? embedDescription : plainText?.description;
  if (!title || !description) return null;
  return {
    ...base,
    category: channelConfig.category,
    language: channelConfig.language,
    title,
    description,
    imageUrl: embed?.image?.url ?? embed?.thumbnail?.url ?? null
  };
}

export function parseDelete(message, channelConfig) {
  return { action: "delete", contentType: channelConfig.contentType, discordMessageId: message.id };
}
