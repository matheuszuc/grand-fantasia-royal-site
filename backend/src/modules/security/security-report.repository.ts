import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";

// Um evento de seguranca "cru" com os campos necessarios ao relatorio diario. Inclui o
// e-mail/nome da conta via relacao (quando userId presente). O IP so existe como hash
// irreversivel (ip_hash) — security_events NAO guarda IP em texto puro.
export type SecurityEventRow = Awaited<
  ReturnType<SecurityReportRepository["findEventsPage"]>
>[number];

export class SecurityReportRepository {
  // Sem "since" (carga inicial): busca os N mais recentes (DESC) e devolve em
  // ordem ASC. Com "since" (poll incremental): busca direto em ASC a partir do
  // cursor. As duas chamadas sempre devolvem oldest-first, porque o consumidor
  // (Life Admin Tool) insere cada item recebido no topo da lista na ordem em que
  // chega — se a ordem fosse DESC na carga inicial, o item mais antigo do lote
  // acabaria marcado como "mais recente" na UI.
  async findLiveEvents(input: { since?: Date; afterId?: string; take: number }) {
    const where = input.since
      ? { OR: [{ createdAt: { gt: input.since } }, ...(input.afterId ? [{ createdAt: input.since, id: { gt: input.afterId } }] : [])] }
      : undefined;
    const rows = await prisma.securityEvent.findMany({
      where,
      orderBy: input.since ? [{ createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
      take: input.take,
      select: {
        id: true, eventType: true, userId: true, ipHash: true, userAgent: true,
        metadata: true, createdAt: true, user: { select: { email: true, name: true } }
      }
    });
    return input.since ? rows : rows.reverse();
  }

  findUserByNormalizedEmail(emailNormalized: string) {
    return prisma.user.findUnique({
      where: { emailNormalized },
      select: { id: true, email: true, name: true }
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
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take,
      ...(afterId ? { cursor: { id: afterId }, skip: 1 } : {}),
      select: {
        id: true,
        eventType: true,
        userId: true,
        ipHash: true,
        userAgent: true,
        metadata: true,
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

  async findFilteredEvents(input: {
    start: Date;
    end: Date;
    page: number;
    pageSize: number;
    userId?: string;
    ipHash?: string;
    includedEventTypes?: string[];
    excludedEventTypes?: string[];
    noMatches?: boolean;
  }) {
    if (input.noMatches) return { total: 0, items: [] as SecurityEventRow[] };

    const eventType: Prisma.StringFilter | undefined = input.includedEventTypes
      ? { in: input.includedEventTypes }
      : input.excludedEventTypes
        ? { notIn: input.excludedEventTypes }
        : undefined;
    const where: Prisma.SecurityEventWhereInput = {
      createdAt: { gte: input.start, lt: input.end },
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.ipHash ? { ipHash: input.ipHash } : {}),
      ...(eventType ? { eventType } : {})
    };
    const select = {
      id: true,
      eventType: true,
      userId: true,
      ipHash: true,
      userAgent: true,
      metadata: true,
      createdAt: true,
      user: { select: { email: true, name: true } }
    } satisfies Prisma.SecurityEventSelect;

    const [total, items] = await prisma.$transaction([
      prisma.securityEvent.count({ where }),
      prisma.securityEvent.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        select
      })
    ]);

    return { total, items };
  }
}

export const securityReportRepository = new SecurityReportRepository();
