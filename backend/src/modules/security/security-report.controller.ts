import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { getLiveSecurityEvents, securityReportService } from "./security-report.service.js";

// Le uma string de query param, ou undefined se ausente/nao-string.
function getStringParam(query: unknown, key: string) {
  if (!query || typeof query !== "object" || !(key in query)) {
    return undefined;
  }

  const raw = (query as Record<string, unknown>)[key];

  return typeof raw === "string" ? raw : undefined;
}

// GET /admin/security/daily-report?date=YYYY-MM-DD
// Relatorio diario de seguranca interpretado (ferramenta externa). date obrigatorio; a
// validacao de formato/data real e feita no service, que devolve 400 se invalido.
export async function getSecurityDailyReportController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const date = getStringParam(request.query, "date");

  if (date === undefined) {
    throw new AppError(400, "BAD_REQUEST", "Parametro date e obrigatorio (YYYY-MM-DD).");
  }

  const report = await securityReportService.getDailyReport(date);

  reply.send(report);
}

// GET /admin/security/events?date=YYYY-MM-DD&...
// A validacao completa (inclusive normalizacao do e-mail) fica no service para
// que rota e testes usem o mesmo contrato.
export async function getSecurityEventsController(request: FastifyRequest, reply: FastifyReply) {
  const events = await securityReportService.getEvents(
    request.query && typeof request.query === "object"
      ? request.query as Record<string, unknown>
      : {}
  );

  reply.send(events);
}

export async function getLiveSecurityEventsController(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query && typeof request.query === "object" ? request.query as Record<string, unknown> : {};
  reply.send(await getLiveSecurityEvents(query));
}
