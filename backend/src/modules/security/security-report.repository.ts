import { prisma } from "../../database/prisma.js";
import type { Prisma } from "@prisma/client";

// Um evento de seguranca "cru" com os campos necessarios ao relatorio diario. Inclui o
// e-mail/nome da conta via relacao (quando userId presente). O IP so existe como hash
// irreversivel (ip_hash) — security_events NAO guarda IP em texto puro.
export type SecurityEventRow = Awaited<
  ReturnType<SecurityReportRepository["findEventsPage"]>
>[number];

export class SecurityReportRepository {
  findUserByNormalizedEmail(emailNormalized: string) {
    return prisma.user.findUnique({
      where: { emailNormalized },
      select: { id: true, email: true, name: true }
    });
  }

  countEvents(where: Prisma.SecurityEventWhereInput) {
    return prisma.securityEvent.count({ where });
  }

  findEvents(where: Prisma.SecurityEventWhereInput, skip: number, take: number) {
    return prisma.securityEvent.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip,
      take,
      select: {
        id: true,
        eventType: true,
        userId: true,
        ipHash: true,
        userAgent: true,
        metadata: true,
        createdAt: true,
        user: { select: { id: true, email: true, name: true } }
      }
    });
  }

  // Todos os eventos de security_events na faixa [start, end) (corte diario BRT calculado
  // pelo service). Somente leitura. Traz a conta relacionada (email/name) num unico round-
  // trip via include. Pagina por id para manter cursor estavel e memoria limitada mesmo
  // sob ataque; o service agrega cada lote e descarta as linhas cruas em seguida.
  findEventsPage(start: Date, end: Date, afterId: string | undefined, take: number) {
    return prisma.securityEvent.findMany({
      where: {
        createdAt: { gte: start, lt: end }
      },
      orderBy: { id: "asc" },
      take,
      ...(afterId ? { cursor: { id: afterId }, skip: 1 } : {}),
      select: {
        id: true,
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
