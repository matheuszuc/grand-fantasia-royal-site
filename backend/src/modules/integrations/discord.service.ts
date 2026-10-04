import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { createExternalRequestSignal } from "../../utils/external-http.js";
import { discordTokenResponseSchema, discordUserSchema, type DiscordProfile } from "./discord.schemas.js";

const DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize";
const DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token";
const DISCORD_USER_URL = "https://discord.com/api/v10/users/@me";

type DiscordLinkRecord = {
  id: string;
  discordUserId: string | null;
  discordUsername: string | null;
  discordGlobalName: string | null;
  discordAvatar: string | null;
  discordLinkedAt: Date | null;
};

export type DiscordIntegrationRepository = {
  findByUserId(userId: string): Promise<DiscordLinkRecord | null>;
  findOwnerByDiscordUserId(discordUserId: string): Promise<{ id: string } | null>;
  link(userId: string, profile: DiscordProfile): Promise<DiscordLinkRecord>;
  disconnect(userId: string): Promise<DiscordLinkRecord>;
};

// Campos zerados ao desvincular o Discord. Reusado pela troca de e-mail, que desvincula
// na mesma transacao em que troca o endereco.
export const DISCORD_UNLINK_DATA = {
  discordUserId: null,
  discordUsername: null,
  discordGlobalName: null,
  discordAvatar: null,
  discordLinkedAt: null
} as const;

const prismaDiscordIntegrationRepository: DiscordIntegrationRepository = {
  findByUserId(userId) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        discordUserId: true,
        discordUsername: true,
        discordGlobalName: true,
        discordAvatar: true,
        discordLinkedAt: true
      }
    });
  },
  findOwnerByDiscordUserId(discordUserId) {
    return prisma.user.findUnique({ where: { discordUserId }, select: { id: true } });
  },
  link(userId, profile) {
    return prisma.user.update({
      where: { id: userId },
      data: {
        discordUserId: profile.id,
        discordUsername: profile.username,
        discordGlobalName: profile.global_name,
        discordAvatar: profile.avatar,
        discordLinkedAt: new Date()
      },
      select: {
        id: true,
        discordUserId: true,
        discordUsername: true,
        discordGlobalName: true,
        discordAvatar: true,
        discordLinkedAt: true
      }
    });
  },
  disconnect(userId) {
    return prisma.user.update({
      where: { id: userId },
      data: DISCORD_UNLINK_DATA,
      select: {
        id: true,
        discordUserId: true,
        discordUsername: true,
        discordGlobalName: true,
        discordAvatar: true,
        discordLinkedAt: true
      }
    });
  }
};

export type DiscordOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

function getDiscordConfig(): DiscordOAuthConfig {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || !env.DISCORD_REDIRECT_URI) {
    throw new AppError(
      503,
      "DISCORD_OAUTH_NOT_CONFIGURED",
      "Integracao com Discord indisponivel no momento."
    );
  }

  return {
    clientId: env.DISCORD_CLIENT_ID,
    clientSecret: env.DISCORD_CLIENT_SECRET,
    redirectUri: env.DISCORD_REDIRECT_URI
  };
}

function avatarUrl(record: DiscordLinkRecord) {
  if (!record.discordUserId || !record.discordAvatar) return null;

  return `https://cdn.discordapp.com/avatars/${record.discordUserId}/${record.discordAvatar}.png?size=128`;
}

function publicStatus(record: DiscordLinkRecord) {
  const linked = Boolean(record.discordUserId);

  return {
    provider: "discord" as const,
    linked,
    account: linked
      ? {
          id: record.discordUserId,
          username: record.discordUsername,
          globalName: record.discordGlobalName,
          displayName: record.discordGlobalName ?? record.discordUsername,
          avatarUrl: avatarUrl(record),
          linkedAt: record.discordLinkedAt?.toISOString() ?? null
        }
      : null
  };
}

export class DiscordIntegrationService {
  constructor(
    private readonly repository: DiscordIntegrationRepository = prismaDiscordIntegrationRepository,
    private readonly fetchImplementation: typeof fetch = fetch,
    private readonly configProvider: () => DiscordOAuthConfig = getDiscordConfig,
    private readonly timeoutProvider: () => number = () => env.EXTERNAL_HTTP_TIMEOUT_MS
  ) {}

  getStateSecret() {
    return this.configProvider().clientSecret;
  }

  buildAuthorizationUrl(state: string) {
    const config = this.configProvider();
    const url = new URL(DISCORD_AUTHORIZE_URL);
    url.searchParams.set("client_id", config.clientId);
    url.searchParams.set("redirect_uri", config.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "identify");
    url.searchParams.set("state", state);

    return url.toString();
  }

  async getStatus(userId: string) {
    const record = await this.repository.findByUserId(userId);

    if (!record) {
      throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
    }

    return publicStatus(record);
  }

  async exchangeCode(code: string) {
    const config = this.configProvider();
    try {
      const tokenResponse = await this.fetchImplementation(DISCORD_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: config.redirectUri
        }),
        signal: createExternalRequestSignal(this.timeoutProvider())
      });

      if (!tokenResponse.ok) {
        throw new AppError(502, "DISCORD_OAUTH_FAILED", "Erro ao conectar Discord.");
      }

      const token = discordTokenResponseSchema.safeParse(await tokenResponse.json());

      if (!token.success) {
        throw new AppError(502, "DISCORD_OAUTH_FAILED", "Resposta invalida do Discord.");
      }

      const userResponse = await this.fetchImplementation(DISCORD_USER_URL, {
        headers: { Authorization: `${token.data.token_type} ${token.data.access_token}` },
        signal: createExternalRequestSignal(this.timeoutProvider())
      });

      if (!userResponse.ok) {
        throw new AppError(502, "DISCORD_OAUTH_FAILED", "Erro ao consultar conta Discord.");
      }

      const profile = discordUserSchema.safeParse(await userResponse.json());

      if (!profile.success) {
        throw new AppError(502, "DISCORD_OAUTH_FAILED", "Resposta invalida do Discord.");
      }

      return profile.data;
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      throw new AppError(503, "DISCORD_OAUTH_FAILED", "Discord indisponivel no momento.");
    }
  }

  async link(userId: string, profile: DiscordProfile) {
    const current = await this.repository.findByUserId(userId);

    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
    }

    if (current.discordUserId && current.discordUserId !== profile.id) {
      throw new AppError(
        409,
        "DISCORD_RECONNECT_MISMATCH",
        "Desconecte a conta atual antes de vincular outro Discord."
      );
    }

    const owner = await this.repository.findOwnerByDiscordUserId(profile.id);

    if (owner && owner.id !== userId) {
      throw new AppError(
        409,
        "DISCORD_ALREADY_LINKED",
        "Este Discord ja esta conectado a outra conta do site."
      );
    }

    try {
      return publicStatus(await this.repository.link(userId, profile));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError(
          409,
          "DISCORD_ALREADY_LINKED",
          "Este Discord ja esta conectado a outra conta do site."
        );
      }

      throw error;
    }
  }

  async disconnect(userId: string) {
    const current = await this.repository.findByUserId(userId);

    if (!current) {
      throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
    }

    return publicStatus(await this.repository.disconnect(userId));
  }
}

export const discordIntegrationService = new DiscordIntegrationService();
