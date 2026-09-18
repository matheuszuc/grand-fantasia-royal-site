import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { securityReportService } from "./security-report.service.js";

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

// GET /admin/security/events — investigacao paginada, inclusive por e-mail
// normalizado. O e-mail nunca e pesquisado em metadata nem duplicado no evento.
export async function getSecurityEventsController(request: FastifyRequest, reply: FastifyReply) {
  const query = request.query && typeof request.query === "object"
    ? request.query as Record<string, unknown>
    : {};
  const input = Object.fromEntries(Object.entries(query).map(([key, value]) => [
    key,
    typeof value === "string" ? value : undefined
  ]));
  reply.send(await securityReportService.getEvents(input));
}
