import { prisma } from "../../database/prisma.js";

// Um evento de seguranca "cru" com os campos necessarios ao relatorio diario. Inclui o
// e-mail/nome da conta via relacao (quando userId presente). O IP so existe como hash
// irreversivel (ip_hash) — security_events NAO guarda IP em texto puro.
export type SecurityEventRow = Awaited<
  ReturnType<SecurityReportRepository["findEventsForDay"]>
>[number];

export class SecurityReportRepository {
  // Todos os eventos de security_events na faixa [start, end) (corte diario BRT calculado
  // pelo service). Somente leitura. Traz a conta relacionada (email/name) num unico round-
  // trip via include. Ordenado por createdAt asc para amostragem estavel. Para UM dia o
  // volume e pequeno; agregamos em memoria no service (sem paginacao — decisao do produto).
  findEventsForDay(start: Date, end: Date) {
    return prisma.securityEvent.findMany({
      where: {
        createdAt: { gte: start, lt: end }
      },
      orderBy: { createdAt: "asc" },
      select: {
        eventType: true,
        userId: true,
        ipHash: true,
        userAgent: true,
        createdAt: true,
        user: {
          select: {
            email: true,
            name: true
          }
        }
      }
    });
  }
}

export const securityReportRepository = new SecurityReportRepository();
