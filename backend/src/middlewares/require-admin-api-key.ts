import type { FastifyRequest } from "fastify";

import { adminApiKeyService } from "../modules/admin/admin-api-key.service.js";
import { AppError } from "../utils/safe-error.js";

function getSingleHeaderValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

// preHandler factory: exige uma API key valida no header X-Admin-Api-Key, com escopo
// compativel com a rota. Uma key com scope "*" cobre qualquer rota; caso contrario o
// scope precisa bater exatamente com requiredScope. Anexa request.adminActor.
export function requireAdminApiKey(requiredScope: string) {
  return async function requireAdminApiKeyHandler(request: FastifyRequest) {
    const provided = getSingleHeaderValue(request.headers["x-admin-api-key"]);

    if (!provided) {
      throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
    }

    const key = await adminApiKeyService.findActiveBySecret(provided);

    if (!key) {
      throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
    }

    if (key.scope !== "*" && key.scope !== requiredScope) {
      throw new AppError(403, "FORBIDDEN", "Escopo insuficiente para esta operacao.");
    }

    if (key.user.role !== "ADMIN" || key.user.status !== "active") {
      throw new AppError(403, "FORBIDDEN", "Acesso negado.");
    }

    request.adminActor = {
      userId: key.userId,
      via: "api_key",
      apiKeyId: key.id,
      scope: key.scope
    };

    // Observabilidade: nao bloqueia a requisicao nem falha se a escrita der erro.
    void adminApiKeyService.touchLastUsed(key.id).catch(() => {});
  };
}
