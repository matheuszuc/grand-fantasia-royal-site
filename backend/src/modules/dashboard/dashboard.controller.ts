import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { dashboardService } from "./dashboard.service.js";
import { financeService, parseFinanceQuery } from "./finance.service.js";

function getRequestInfo(request: FastifyRequest) {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  };
}

export async function getCurrentUserDashboardController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const dashboard = await dashboardService.getCurrentUserDashboard(
    request.cookies,
    getRequestInfo(request)
  );

  reply.send(dashboard);
}

// Le um inteiro de um query param (string), ou undefined se ausente/invalido.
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

// GET /admin/dashboard/revenue?month=X&year=Y
// Faturamento mensal de pedidos pagos (ferramenta externa). month/year obrigatorios; a
// validacao de faixa (1-12 / ano) e feita no service, que devolve 400 se invalidos.
export async function getAdminRevenueDashboardController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const month = getIntParam(request.query, "month");
  const year = getIntParam(request.query, "year");

  if (month === undefined || year === undefined) {
    throw new AppError(400, "BAD_REQUEST", "Parametros month e year sao obrigatorios.");
  }

  const revenue = await dashboardService.getMonthlyRevenue(month, year);

  reply.send(revenue);
}

export async function getFinanceSummaryController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await financeService.getSummary(parseFinanceQuery(request.query)));
}

export async function getFinanceTimeseriesController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await financeService.getTimeseries(parseFinanceQuery(request.query)));
}

export async function getFinanceSourcesController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await financeService.getSources(parseFinanceQuery(request.query)));
}

export async function getFinanceRoyalCoinPackagesController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await financeService.getRoyalCoinPackages(parseFinanceQuery(request.query)));
}

export async function getFinanceTransactionsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await financeService.getTransactions(parseFinanceQuery(request.query)));
}

export async function getFinanceIntegrityController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await financeService.getIntegrity(parseFinanceQuery(request.query)));
}
