import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { tokenService } from "../security/token.service.js";

// Prefixo identificavel do segredo (ajuda a reconhecer a key em logs/leaks e permite
// exibir um trecho nao-secreto na listagem via keyPrefix).
const KEY_SECRET_PREFIX = "suk_";
const KEY_PREFIX_DISPLAY_LENGTH = 12; // "suk_" + 8 chars

export class AdminApiKeyService {
  // Gera uma nova key: retorna o segredo em texto puro UMA UNICA VEZ (nunca persistido)
  // e o registro com apenas o hash SHA-256 armazenado.
  async createKey(input: {
    userId: string;
    label: string;
    scope: string;
    createdByUserId: string;
  }) {
    const owner = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { role: true, status: true }
    });
    if (!owner || owner.role !== "ADMIN" || owner.status !== "active") {
      throw new AppError(409, "CONFLICT", "API key so pode ser emitida para um ADMIN ativo.");
    }

    const secret = `${KEY_SECRET_PREFIX}${tokenService.generateOpaqueToken(32)}`;
    const record = await prisma.adminApiKey.create({
      data: {
        userId: input.userId,
        label: input.label,
        scope: input.scope,
        keyHash: tokenService.hashToken(secret),
        keyPrefix: secret.slice(0, KEY_PREFIX_DISPLAY_LENGTH),
        createdByUserId: input.createdByUserId
      }
    });

    return { record, secret };
  }

  revokeAllForUser(userId: string, reason: string) {
    return prisma.adminApiKey.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason }
    });
  }

  // Busca a key ativa (nao revogada) pelo segredo, hasheando via tokenService. Inclui o
  // dono para conferencia de role. Retorna null se ausente/invalida/revogada.
  async findActiveBySecret(secret: string) {
    const keyHash = tokenService.hashToken(secret);

    return prisma.adminApiKey.findFirst({
      where: {
        keyHash,
        revokedAt: null
      },
      include: {
        user: {
          select: {
            id: true,
            role: true,
            status: true
          }
        }
      }
    });
  }

  // Atualiza lastUsedAt. Chamado de forma nao-bloqueante pelo middleware.
  touchLastUsed(id: string) {
    return prisma.adminApiKey.update({
      where: { id },
      data: { lastUsedAt: new Date() }
    });
  }

  list() {
    return prisma.adminApiKey.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        userId: true,
        label: true,
        scope: true,
        keyPrefix: true,
        lastUsedAt: true,
        createdAt: true,
        revokedAt: true,
        revokedReason: true
      }
    });
  }

  // Revoga a key se existir. Retorna null se nao encontrada; idempotente se ja revogada.
  async revoke(id: string, reason: string) {
    const existing = await prisma.adminApiKey.findUnique({ where: { id } });

    if (!existing) {
      return null;
    }

    if (existing.revokedAt) {
      return existing;
    }

    return prisma.adminApiKey.update({
      where: { id },
      data: {
        revokedAt: new Date(),
        revokedReason: reason
      }
    });
  }
}

export const adminApiKeyService = new AdminApiKeyService();
