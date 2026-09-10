function memberHasAllowedRole(member, allowedRoleIds) {
  if (!member || allowedRoleIds.size === 0) return false;

  const roleCache = member.roles?.cache;
  if (roleCache?.has) {
    return [...allowedRoleIds].some((roleId) => roleCache.has(roleId));
  }

  const roleIds = Array.isArray(member.roles) ? member.roles : [];
  return roleIds.some((roleId) => allowedRoleIds.has(String(roleId)));
}

// Shared gate for creates, edits, deletes and backfill. Guild and channels are
// mandatory; author restrictions are opt-in because Discord channel permissions
// already restrict who can publish. With any allowlist enabled, retain the
// stricter policy, including the separate webhook allowlist.
export function authorizeMessage(message, config) {
  if (!message || !config.channels?.has(message.channelId)) {
    return { authorized: false, reason: "unconfigured_channel" };
  }

  if (!config.guildId || message.guildId !== config.guildId) {
    return { authorized: false, reason: "unauthorized_guild" };
  }

  if (config.allowedAuthorIds.size === 0 && config.allowedRoleIds.size === 0 && config.allowedWebhookIds.size === 0) {
    return { authorized: true, reason: "allowed_channel" };
  }

  if (message.webhookId) {
    return config.allowedWebhookIds.has(message.webhookId)
      ? { authorized: true, reason: "allowed_webhook" }
      : { authorized: false, reason: "unauthorized_webhook" };
  }

  if (!message.author?.id || message.author.bot) {
    return { authorized: false, reason: "bot_or_missing_author" };
  }

  if (config.allowedAuthorIds.has(message.author.id)) {
    return { authorized: true, reason: "allowed_author" };
  }

  if (memberHasAllowedRole(message.member, config.allowedRoleIds)) {
    return { authorized: true, reason: "allowed_role" };
  }

  return { authorized: false, reason: "unauthorized_author" };
}
