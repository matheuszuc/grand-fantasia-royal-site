import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { gfDatabaseService } from "./gf-database.service.js";

// Le uma string nao-vazia de um query param, ou null se ausente/vazia/invalida.
function getStringParam(query: unknown, key: string) {
  if (!query || typeof query !== "object" || !(key in query)) {
    return null;
  }

  const raw = (query as Record<string, unknown>)[key];

  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();

  return trimmed.length > 0 ? trimmed : null;
}

// Le um inteiro positivo de um query param (string), ou null se ausente/invalido.
function getPositiveIntParam(query: unknown, key: string) {
  if (!query || typeof query !== "object" || !(key in query)) {
    return null;
  }

  const raw = (query as Record<string, unknown>)[key];

  if (typeof raw !== "string") {
    return null;
  }

  const parsed = Number.parseInt(raw, 10);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

// GET /admin/game/inventory?nickname=X
// Inventario consolidado (mochila + banco) de toda a conta dona do personagem cujo nick
// foi informado. 400 se nickname ausente; 404 se o nick nao existir no jogo.
export async function getGameAccountInventoryController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const nickname = getStringParam(request.query, "nickname");

  if (!nickname) {
    throw new AppError(400, "BAD_REQUEST", "Parametro nickname e obrigatorio.");
  }

  const result = await gfDatabaseService.getAccountInventoryByNickname(nickname);

  if (!result) {
    throw new AppError(404, "NOT_FOUND", "Personagem nao encontrado.");
  }

  reply.send(result);
}

// GET /admin/game/item-holdings?itemId=X
// Total do item existente no jogo + top 50 contas com mais desse item (mochila/banco).
// 400 se itemId ausente ou nao for inteiro positivo.
export async function getGameItemHoldingsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const itemId = getPositiveIntParam(request.query, "itemId");

  if (itemId === null) {
    throw new AppError(400, "BAD_REQUEST", "Parametro itemId e obrigatorio e deve ser um inteiro positivo.");
  }

  const result = await gfDatabaseService.getItemHoldings(itemId);

  reply.send(result);
}

// GET /admin/game/gold-ranking
// Total de gold existente no jogo + top 50 contas por gold, cada uma com o detalhamento
// por personagem (nick + gold). Sem parametros.
export async function getGameGoldRankingController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const result = await gfDatabaseService.getGoldRanking();

  reply.send(result);
}
