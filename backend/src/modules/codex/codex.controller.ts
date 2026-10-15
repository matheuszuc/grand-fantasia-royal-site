import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { codexService, type CodexItemSource } from "./codex.service.js";

const DEFAULT_LIMIT = 60;
const MAX_LIMIT = 120;
// `page` so era validado como > 0, entao ?page=50000000 virava um OFFSET gigante
// e forcava um sort/scan completo por requisicao. O catalogo tem ordens de
// grandeza menos itens que isto; o teto e folgado e limita o custo por chamada.
const MAX_PAGE = 1_000;
// Mesmo raciocinio para o IN (...): o numero de ItemTypes reais e pequeno.
const MAX_ITEM_TYPES = 32;
// Termo de busca publico: nomes de item sao curtos; termos enormes so custam ILIKE.
export const MAX_SEARCH_LENGTH = 100;

function getStringQueryParam(query: unknown, key: string) {
  if (!query || typeof query !== "object" || !(key in query)) {
    return undefined;
  }

  const value = (query as Record<string, unknown>)[key];

  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getIntQueryParam(query: unknown, key: string, fallback: number) {
  const value = getStringQueryParam(query, key);

  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// Accepts a single code ("7") or a comma-separated list ("7,8,9") so macro
// categories (Armas, Armaduras, ...) can filter multiple ItemTypes server-side.
function getItemTypesParam(query: unknown): number[] | undefined {
  const value = getStringQueryParam(query, "itemType");

  if (!value) {
    return undefined;
  }

  const types = value
    .split(",")
    .map((entry) => Number.parseInt(entry.trim(), 10))
    .filter((parsed) => Number.isInteger(parsed) && parsed >= 0);

  return types.length > 0 ? types.slice(0, MAX_ITEM_TYPES) : undefined;
}

function getSourceParam(query: unknown): CodexItemSource | undefined {
  const source = getStringQueryParam(query, "source");

  if (source === "item" || source === "itemmall") {
    return source;
  }

  return undefined;
}

function getItemIdParam(params: unknown) {
  if (!params || typeof params !== "object" || !("id" in params)) {
    return null;
  }

  const rawId = (params as { id?: unknown }).id;
  const id = typeof rawId === "string" ? Number.parseInt(rawId, 10) : NaN;

  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function listCodexItemsController(request: FastifyRequest, reply: FastifyReply) {
  const page = Math.min(getIntQueryParam(request.query, "page", 1), MAX_PAGE);
  const limit = Math.min(getIntQueryParam(request.query, "limit", DEFAULT_LIMIT), MAX_LIMIT);
  const search = getStringQueryParam(request.query, "search");

  if (search && search.length > MAX_SEARCH_LENGTH) {
    throw new AppError(400, "BAD_REQUEST", "Termo de busca muito longo.");
  }

  const source = getSourceParam(request.query);
  const itemTypes = getItemTypesParam(request.query);
  const result = await codexService.listItems({ page, limit, search, source, itemTypes });

  reply.send(result);
}

export async function getCodexItemController(request: FastifyRequest, reply: FastifyReply) {
  const id = getItemIdParam(request.params);

  if (id === null) {
    throw new AppError(404, "NOT_FOUND", "Item nao encontrado.");
  }

  const item = await codexService.getItemById(id);

  if (!item) {
    throw new AppError(404, "NOT_FOUND", "Item nao encontrado.");
  }

  reply.send(item);
}
