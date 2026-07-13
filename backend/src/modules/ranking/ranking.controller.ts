import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { prisma } from "../../database/prisma.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import { runMonthlyRankingJob } from "./ranking-cron.service.js";
import { rankingService } from "./ranking.service.js";

// Corpo do disparo manual do snapshot mensal. confirmationCode: mesma protecao dos
// demais endpoints admin sensiveis (validado contra ADMIN_RESET_CONFIRMATION_CODE).
const snapshotRankingBodySchema = z
  .object({
    confirmationCode: z.string().min(1)
  })
  .strict();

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

  await runMonthlyRankingJob();

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const players = await prisma.rankingMonthlySnapshot.count({
    where: { snapshotMonth: month, snapshotYear: year }
  });

  reply.send({
    snapshot: { month, year, players }
  });
}
