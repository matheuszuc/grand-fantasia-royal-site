import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";

const safeActivityTypes = [
  "REGISTER_CREATED",
  "ACCOUNT_CREATED",
  "EMAIL_VERIFIED",
  "PASSWORD_RESET_SUCCESS"
] as const;

export type SafeActivityType = (typeof safeActivityTypes)[number];

export class DashboardRepository {
  findSafeUserById(userId: string) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
        createdAt: true,
        lastLoginAt: true
      }
    });
  }

  findSafeActivityByUserId(userId: string) {
    return prisma.securityEvent.findMany({
      where: {
        userId,
        eventType: {
          in: [...safeActivityTypes]
        }
      },
      orderBy: {
        createdAt: "desc"
      },
      take: 20,
      select: {
        eventType: true,
        createdAt: true
      }
    });
  }

  getUserApSummary(userId: string) {
    return prisma.$transaction(async (tx) => {
      const [walletBalance, activeCycle, paidOrders, visibleTiers] = await Promise.all([
        tx.walletTransaction.aggregate({
          where: {
            userId,
            currencyType: "AP",
            status: "posted"
          },
          _sum: {
            amount: true
          }
        }),
        tx.userRewardCycle.findFirst({
          where: {
            userId,
            status: "active"
          },
          orderBy: {
            cycleNumber: "desc"
          },
          select: {
            accumulatedUp: true,
            cycleNumber: true
          }
        }),
        tx.order.aggregate({
          where: {
            userId,
            status: {
              in: ["paid", "fulfilled"]
            }
          },
          _count: {
            _all: true
          }
        }),
        // Meta do card = ultimo rank visivel da Escala (mesma regra de getPublicTiers).
        tx.rewardTier.findMany({
          where: { isActive: true },
          orderBy: { displayOrder: "asc" },
          take: env.REWARD_SCALE_VISIBLE_TIERS_LIMIT,
          select: { requiredUpTotal: true }
        })
      ]);

      return {
        availableAp: walletBalance._sum.amount ?? 0,
        cycleAccumulatedAp: activeCycle?.accumulatedUp ?? 0,
        currentCycleNumber: activeCycle?.cycleNumber ?? null,
        paidOrdersCount: paidOrders._count._all,
        scaleGoalPoints: visibleTiers.at(-1)?.requiredUpTotal ?? null
      };
    });
  }

  // Faturamento de pedidos pagos (status paid/fulfilled, currency BRL) com paidAt na faixa
  // [start, end). Retorna o agregado total (soma em centavos + contagem) e o detalhamento
  // por pacote (agrupado por packageCode/packageName, snapshot no proprio pedido). Somente
  // leitura, tudo via Prisma. A faixa de datas ja vem calculada pelo service (corte BRT).
  getMonthlyRevenue(start: Date, end: Date) {
    const where = {
      status: { in: ["paid", "fulfilled"] },
      currency: "BRL",
      paidAt: { gte: start, lt: end }
    };

    return prisma.$transaction(async (tx) => {
      const [totals, byPackage] = await Promise.all([
        tx.order.aggregate({
          where,
          _sum: { amountCents: true },
          _count: { _all: true }
        }),
        tx.order.groupBy({
          by: ["packageCode", "packageName"],
          where,
          _sum: { amountCents: true },
          _count: { _all: true },
          orderBy: {
            _sum: { amountCents: "desc" }
          }
        })
      ]);

      return { totals, byPackage };
    });
  }
}

export const dashboardRepository = new DashboardRepository();
