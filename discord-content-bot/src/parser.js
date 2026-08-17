const YOUTUBE_URL = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|live\/)|youtu\.be\/)[\w-]{6,}(?:[^\s<]*)?/i;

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
  const title = embed?.title?.trim();
  const description = embed?.description?.trim();
  if (!title || !description) return null;
  return {
    ...base,
    category: channelConfig.category,
    language: channelConfig.language,
    title,
    description,
    imageUrl: embed.image?.url ?? embed.thumbnail?.url ?? null
  };
}

export function parseDelete(message, channelConfig) {
  return { action: "delete", contentType: channelConfig.contentType, discordMessageId: message.id };
}
