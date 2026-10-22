import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import { rankingService } from "./ranking.service.js";
import { getPublicRecords } from "./ranking-records.service.js";
import { rankingSeasonService } from "./ranking-season.service.js";

// Corpo do disparo manual do snapshot mensal. confirmationCode: mesma protecao dos
// demais endpoints admin sensiveis (validado contra ADMIN_RESET_CONFIRMATION_CODE).
const snapshotRankingBodySchema = z
  .object({
    confirmationCode: z.string().min(1)
  })
  .strict();

const adminSnapshotListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20)
}).strict();

const adminSnapshotParamsSchema = z.object({ id: z.string().uuid() }).strict();

function getSearchParam(query: unknown) {
  if (!query || typeof query !== "object" || !("search" in query)) {
    return undefined;
  }

  const search = (query as { search?: unknown }).search;

  return typeof search === "string" ? search : undefined;
}

// Le um inteiro positivo de um query param (string), ou undefined se ausente/invalido.
function getIntParam(query: unknown, key: string) {
  if (!query || typeof query !== "object" || !(key in query)) {
    return undefined;
  }

  const raw = (query as Record<string, unknown>)[key];

  if (typeof raw !== "string") {
    return undefined;
  }

  const parsed = Number.parseInt(raw, 10);

  return Number.isInteger(parsed) ? parsed : undefined;
}

export async function getMvpRankingController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const ranking = await rankingService.getMvpRanking(getSearchParam(request.query));

  reply.send({
    ranking
  });
}

export async function getMonthlyMvpRankingController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const result = await rankingService.getMonthlyRanking(getSearchParam(request.query));

  reply.send(result);
}

export async function getRecordsController(_request: FastifyRequest, reply: FastifyReply) {
  reply.send({ records: await getPublicRecords() });
}

export async function getAdminChampionsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const month = getIntParam(request.query, "month");
  const year = getIntParam(request.query, "year");
  const validMonth = typeof month === "number" && month >= 1 && month <= 12 ? month : undefined;
  const validYear = typeof year === "number" && year >= 2000 && year <= 2100 ? year : undefined;

  const champions = await rankingService.getChampions(validMonth, validYear);

  reply.send({
    champions
  });
}

// Dispara manualmente o fechamento mensal do ranking (substitui o cron do dia 4). A
// logica interna de runMonthlyRankingJob e preservada: aqui apenas validamos o codigo
// de confirmacao e, apos rodar, reportamos quantos jogadores ficaram no snapshot do
// mes corrente. O job nunca lanca (falha do GF degrada graciosamente) — por isso o
// numero de players e lido do proprio snapshot persistido.
export async function postAdminSnapshotRankingController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = snapshotRankingBodySchema.parse(request.body);
  assertResetConfirmationCode(body.confirmationCode);

  const result = await rankingSeasonService.resetRankingSeason({
    source: "manual",
    initiatedBy: request.adminActor?.userId
  });
  reply.send({ reset: result });
}

export async function getAdminRankingHistoryController(_request: FastifyRequest, reply: FastifyReply) {
  reply.send({ seasons: await rankingSeasonService.getHistory() });
}

export async function postAdminRankingSnapshotController(request: FastifyRequest, reply: FastifyReply) {
  const snapshot = await rankingSeasonService.captureAdminSnapshot({ initiatedBy: request.adminActor?.userId });
  reply.status(201).send({ snapshot });
}

export async function getAdminRankingSnapshotsController(request: FastifyRequest, reply: FastifyReply) {
  const query = adminSnapshotListQuerySchema.parse(request.query ?? {});
  reply.send(await rankingSeasonService.listAdminSnapshots(query.page, query.pageSize));
}

export async function getAdminRankingSnapshotController(request: FastifyRequest, reply: FastifyReply) {
  const { id } = adminSnapshotParamsSchema.parse(request.params ?? {});
  reply.send({ snapshot: await rankingSeasonService.getAdminSnapshot(id) });
}
