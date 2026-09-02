function memberHasAllowedRole(member, allowedRoleIds) {
  if (!member || allowedRoleIds.size === 0) return false;

  const roleCache = member.roles?.cache;
  if (roleCache?.has) {
    return [...allowedRoleIds].some((roleId) => roleCache.has(roleId));
  }

  const roleIds = Array.isArray(member.roles) ? member.roles : [];
  return roleIds.some((roleId) => allowedRoleIds.has(String(roleId)));
}

// Fail closed and keep this policy as the single authorization gate for creates,
// edits, deletes and historical backfill. Discord webhooks appear as bot authors,
// so they are accepted only through their own explicit webhook allowlist.
export function authorizeMessage(message, config) {
  // IDs de canal do Discord sao globais. Restringir a lista exata configurada mantem
  // a policy fechada sem exigir um segundo identificador do operador.
  if (!message || !config.channels?.has(message.channelId)) {
    return { authorized: false, reason: "unconfigured_channel" };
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
