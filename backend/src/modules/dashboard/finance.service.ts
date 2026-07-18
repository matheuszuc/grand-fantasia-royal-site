import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";

export const FINANCE_TIMEZONE = "America/Sao_Paulo";
export const FINANCE_CURRENCY = "BRL";
export const FINANCE_REVENUE_SOURCES = ["BATTLE_PASS", "ROYAL_COIN"] as const;

export type FinanceRevenueSource = (typeof FINANCE_REVENUE_SOURCES)[number];
export type FinanceGroupBy = "day" | "month";
export type FinanceStatusFilter =
  | "APPROVED"
  | "PENDING"
  | "REFUNDED"
  | "CHARGEBACK"
  | "CANCELLED"
  | "FAILED";

type FinanceQueryInput = {
  from?: string;
  to?: string;
  timezone?: string;
  month?: number;
  year?: number;
  groupBy?: FinanceGroupBy;
  page?: number;
  pageSize?: number;
  status?: FinanceStatusFilter;
};

type OrderSnapshot = {
  packageCode: string;
  packageName: string;
  rewardType: string;
  rewardAmount: number;
  metadata: unknown;
};

type PaymentWithOrder = {
  id: string;
  orderId: string;
  status: string;
  provider: string;
  providerPaymentId: string | null;
  amountCents: number;
  currency: string;
  approvedAt: Date | null;
  refundedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  order: OrderSnapshot & {
    id: string;
    orderNumber: string;
    amountCents: number;
    currency: string;
    status: string;
    paidAt: Date | null;
    user: {
      id: string;
      name: string;
      email: string;
    };
  };
};

const supportedTimezones = new Set([FINANCE_TIMEZONE]);
const approvedPaymentStatuses = ["approved"] as const;
const pendingPaymentStatuses = ["pending", "processing"] as const;
const refundedPaymentStatuses = ["refunded"] as const;
const chargebackPaymentStatuses = ["chargeback", "disputed"] as const;
const cancelledPaymentStatuses = ["cancelled", "expired"] as const;
const failedPaymentStatuses = ["failed", "rejected"] as const;

const paymentStatusesByFilter: Record<FinanceStatusFilter, readonly string[]> = {
  APPROVED: approvedPaymentStatuses,
  PENDING: pendingPaymentStatuses,
  REFUNDED: refundedPaymentStatuses,
  CHARGEBACK: chargebackPaymentStatuses,
  CANCELLED: cancelledPaymentStatuses,
  FAILED: failedPaymentStatuses
};

const sourceLabels: Record<FinanceRevenueSource, string> = {
  BATTLE_PASS: "Passe de Batalha",
  ROYAL_COIN: "Compra de Royal Coin"
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function normalizeFinanceRevenueSource(order: OrderSnapshot): FinanceRevenueSource | null {
  const metadata = asRecord(order.metadata);
  const explicitSource = metadata?.revenueSource ?? metadata?.financeSource;

  if (explicitSource === "BATTLE_PASS" || explicitSource === "ROYAL_COIN") {
    return explicitSource;
  }

  if (explicitSource === "REWARD_SCALE" || explicitSource === "OTHER") {
    return null;
  }

  const packageCode = order.packageCode.toLowerCase();
  const rewardType = order.rewardType.toUpperCase();

  if (
    packageCode.startsWith("battle-pass") ||
    packageCode.startsWith("battle_pass") ||
    packageCode.startsWith("bp-") ||
    packageCode.startsWith("bp_") ||
    rewardType === "BATTLE_PASS"
  ) {
    return "BATTLE_PASS";
  }

  if (rewardType === "AP" || rewardType === "ROYAL_COIN") {
    return "ROYAL_COIN";
  }

  return null;
}

export function calculateSharePercentage(value: number, total: number) {
  if (total <= 0 || value <= 0) {
    return 0;
  }

  return Math.round((value / total) * 10_000) / 100;
}

export function calculateAverageTicket(totalRevenue: number, transactions: number) {
  if (transactions <= 0) {
    return 0;
  }

  return Math.trunc(totalRevenue / transactions);
}

function toSourceTotals() {
  return {
    BATTLE_PASS: { revenue: 0, transactions: 0 },
    ROYAL_COIN: { revenue: 0, transactions: 0 }
  } satisfies Record<FinanceRevenueSource, { revenue: number; transactions: number }>;
}

function parsePositiveInt(value: unknown, fallback: number, min: number, max: number) {
  const numberValue = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);

  if (!Number.isInteger(numberValue)) {
    return fallback;
  }

  return Math.min(Math.max(numberValue, min), max);
}

function assertTimezone(timezone?: string) {
  const normalized = timezone?.trim() || FINANCE_TIMEZONE;

  if (!supportedTimezones.has(normalized)) {
    throw new AppError(400, "BAD_REQUEST", "Timezone nao suportado.");
  }

  return normalized;
}

function getSaoPauloDateParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: FINANCE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const byType = new Map(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(byType.get("year")),
    month: Number(byType.get("month")),
    day: Number(byType.get("day"))
  };
}

function saoPauloLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
) {
  return new Date(Date.UTC(year, month - 1, day, hour + 3, minute, second, millisecond));
}

function parseDateBoundary(value: string, endOfDay: boolean) {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (dateOnly) {
    const [, year, month, day] = dateOnly;

    return saoPauloLocalToUtc(
      Number(year),
      Number(month),
      Number(day),
      endOfDay ? 23 : 0,
      endOfDay ? 59 : 0,
      endOfDay ? 59 : 0,
      endOfDay ? 999 : 0
    );
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, "BAD_REQUEST", "Periodo financeiro invalido.");
  }

  return parsed;
}

function resolvePeriod(input: FinanceQueryInput = {}) {
  const timezone = assertTimezone(input.timezone);

  if (input.from || input.to) {
    const from = input.from ? parseDateBoundary(input.from, false) : new Date(0);
    const to = input.to ? parseDateBoundary(input.to, true) : new Date();

    if (from > to) {
      throw new AppError(400, "BAD_REQUEST", "Periodo financeiro invalido.");
    }

    return { from, to, timezone };
  }

  const current = getSaoPauloDateParts();
  const month = input.month ?? current.month;
  const year = input.year ?? current.year;

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new AppError(400, "BAD_REQUEST", "Parametro month invalido (esperado 1-12).");
  }

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new AppError(400, "BAD_REQUEST", "Parametro year invalido.");
  }

  return {
    from: saoPauloLocalToUtc(year, month, 1),
    to: saoPauloLocalToUtc(year, month + 1, 1, 0, 0, 0, -1),
    timezone
  };
}

function toExclusiveEnd(to: Date) {
  return new Date(to.getTime() + 1);
}

function buildPeriodResponse(period: ReturnType<typeof resolvePeriod>) {
  return {
    from: period.from.toISOString(),
    to: period.to.toISOString(),
    timezone: period.timezone
  };
}

function dateRangeWhere(period: ReturnType<typeof resolvePeriod>, field: "approvedAt" | "createdAt" | "updatedAt") {
  return {
    [field]: {
      gte: period.from,
      lt: toExclusiveEnd(period.to)
    }
  };
}

function financeSourceFilter() {
  return {
    OR: [
      { metadata: { path: ["revenueSource"], equals: "BATTLE_PASS" } },
      { metadata: { path: ["revenueSource"], equals: "ROYAL_COIN" } },
      { metadata: { path: ["financeSource"], equals: "BATTLE_PASS" } },
      { metadata: { path: ["financeSource"], equals: "ROYAL_COIN" } },
      { rewardType: { in: ["AP", "ROYAL_COIN", "BATTLE_PASS"] } },
      { packageCode: { startsWith: "battle-pass", mode: Prisma.QueryMode.insensitive } },
      { packageCode: { startsWith: "battle_pass", mode: Prisma.QueryMode.insensitive } },
      { packageCode: { startsWith: "bp-", mode: Prisma.QueryMode.insensitive } },
      { packageCode: { startsWith: "bp_", mode: Prisma.QueryMode.insensitive } }
    ],
    NOT: [
      { metadata: { path: ["revenueSource"], equals: "REWARD_SCALE" } },
      { metadata: { path: ["revenueSource"], equals: "OTHER" } },
      { metadata: { path: ["financeSource"], equals: "REWARD_SCALE" } },
      { metadata: { path: ["financeSource"], equals: "OTHER" } }
    ]
  } satisfies Prisma.OrderWhereInput;
}

function paymentWhere(
  period: ReturnType<typeof resolvePeriod>,
  statuses: readonly string[],
  dateField: "approvedAt" | "createdAt" | "updatedAt"
) {
  return {
    status: { in: [...statuses] },
    currency: FINANCE_CURRENCY,
    ...dateRangeWhere(period, dateField),
    order: financeSourceFilter()
  } satisfies Prisma.PaymentWhereInput;
}

function serializeSourceTotals(sourceTotals: ReturnType<typeof toSourceTotals>, totalRevenue: number) {
  return {
    BATTLE_PASS: {
      revenue: sourceTotals.BATTLE_PASS.revenue,
      transactions: sourceTotals.BATTLE_PASS.transactions,
      sharePercentage: calculateSharePercentage(sourceTotals.BATTLE_PASS.revenue, totalRevenue)
    },
    ROYAL_COIN: {
      revenue: sourceTotals.ROYAL_COIN.revenue,
      transactions: sourceTotals.ROYAL_COIN.transactions,
      sharePercentage: calculateSharePercentage(sourceTotals.ROYAL_COIN.revenue, totalRevenue)
    }
  };
}

function summarizePayments(payments: Array<{ amountCents: number; order: OrderSnapshot }>) {
  const sourceTotals = toSourceTotals();
  let totalRevenue = 0;
  let transactions = 0;

  for (const payment of payments) {
    const source = normalizeFinanceRevenueSource(payment.order);

    if (!source) {
      continue;
    }

    sourceTotals[source].revenue += payment.amountCents;
    sourceTotals[source].transactions += 1;
    totalRevenue += payment.amountCents;
    transactions += 1;
  }

  return { totalRevenue, transactions, sourceTotals };
}

function normalizeStatus(status: string): FinanceStatusFilter {
  if (approvedPaymentStatuses.includes(status as (typeof approvedPaymentStatuses)[number])) {
    return "APPROVED";
  }

  if (pendingPaymentStatuses.includes(status as (typeof pendingPaymentStatuses)[number])) {
    return "PENDING";
  }

  if (refundedPaymentStatuses.includes(status as (typeof refundedPaymentStatuses)[number])) {
    return "REFUNDED";
  }

  if (chargebackPaymentStatuses.includes(status as (typeof chargebackPaymentStatuses)[number])) {
    return "CHARGEBACK";
  }

  if (cancelledPaymentStatuses.includes(status as (typeof cancelledPaymentStatuses)[number])) {
    return "CANCELLED";
  }

  return "FAILED";
}

export function mapFinanceTransaction(payment: PaymentWithOrder) {
  const source = normalizeFinanceRevenueSource(payment.order);

  if (!source) {
    return null;
  }

  return {
    orderId: payment.orderId,
    orderNumber: payment.order.orderNumber,
    paymentId: payment.id,
    externalPaymentId: payment.providerPaymentId,
    source,
    sourceLabel: sourceLabels[source],
    productCode: payment.order.packageCode,
    productName: payment.order.packageName,
    amount: payment.amountCents,
    royalCoinAmount: source === "ROYAL_COIN" ? payment.order.rewardAmount : null,
    status: normalizeStatus(payment.status),
    provider: payment.provider,
    currency: payment.currency,
    user: {
      id: payment.order.user.id,
      name: payment.order.user.name,
      email: payment.order.user.email
    },
    createdAt: payment.createdAt.toISOString(),
    approvedAt: payment.approvedAt?.toISOString() ?? null,
    refundedAt: payment.refundedAt?.toISOString() ?? null
  };
}

function buildSourceItems(sourceTotals: ReturnType<typeof toSourceTotals>, totalRevenue: number) {
  return FINANCE_REVENUE_SOURCES.map((source) => {
    const totals = sourceTotals[source];

    return {
      source,
      label: sourceLabels[source],
      revenue: totals.revenue,
      transactions: totals.transactions,
      averageTicket: calculateAverageTicket(totals.revenue, totals.transactions),
      sharePercentage: calculateSharePercentage(totals.revenue, totalRevenue)
    };
  });
}

function getQueryString(query: unknown, key: string) {
  if (!query || typeof query !== "object") {
    return undefined;
  }

  const value = (query as Record<string, unknown>)[key];

  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getQueryNumber(query: unknown, key: string) {
  const value = getQueryString(query, key);

  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);

  return Number.isInteger(parsed) ? parsed : undefined;
}

export function parseFinanceQuery(query: unknown): FinanceQueryInput {
  const status = getQueryString(query, "status")?.toUpperCase();
  const groupBy = getQueryString(query, "groupBy");

  if (status && !(status in paymentStatusesByFilter)) {
    throw new AppError(400, "BAD_REQUEST", "Status financeiro invalido.");
  }

  if (groupBy && groupBy !== "day" && groupBy !== "month") {
    throw new AppError(400, "BAD_REQUEST", "Agrupamento financeiro invalido.");
  }

  return {
    from: getQueryString(query, "from"),
    to: getQueryString(query, "to"),
    timezone: getQueryString(query, "timezone"),
    month: getQueryNumber(query, "month"),
    year: getQueryNumber(query, "year"),
    groupBy: groupBy as FinanceGroupBy | undefined,
    page: parsePositiveInt(getQueryString(query, "page"), 1, 1, 10_000),
    pageSize: parsePositiveInt(getQueryString(query, "pageSize"), 50, 10, 100),
    status: status as FinanceStatusFilter | undefined
  };
}

export class FinanceService {
  async getSummary(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const [approvedPayments, pendingPayments, refundedPayments, chargebackPayments] =
      await Promise.all([
        prisma.payment.findMany({
          where: paymentWhere(period, approvedPaymentStatuses, "approvedAt"),
          select: {
            amountCents: true,
            order: {
              select: {
                packageCode: true,
                packageName: true,
                rewardType: true,
                rewardAmount: true,
                metadata: true
              }
            }
          }
        }),
        prisma.payment.findMany({
          where: paymentWhere(period, pendingPaymentStatuses, "createdAt"),
          select: {
            amountCents: true,
            order: {
              select: {
                packageCode: true,
                packageName: true,
                rewardType: true,
                rewardAmount: true,
                metadata: true
              }
            }
          }
        }),
        prisma.payment.findMany({
          where: paymentWhere(period, refundedPaymentStatuses, "updatedAt"),
          select: {
            amountCents: true,
            order: {
              select: {
                packageCode: true,
                packageName: true,
                rewardType: true,
                rewardAmount: true,
                metadata: true
              }
            }
          }
        }),
        prisma.payment.findMany({
          where: paymentWhere(period, chargebackPaymentStatuses, "updatedAt"),
          select: {
            amountCents: true,
            order: {
              select: {
                packageCode: true,
                packageName: true,
                rewardType: true,
                rewardAmount: true,
                metadata: true
              }
            }
          }
        })
      ]);
    const approved = summarizePayments(approvedPayments);
    const pending = summarizePayments(pendingPayments);
    const refunded = summarizePayments(refundedPayments);
    const chargeback = summarizePayments(chargebackPayments);

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      totalRevenue: approved.totalRevenue,
      approvedTransactions: approved.transactions,
      averageTicket: calculateAverageTicket(approved.totalRevenue, approved.transactions),
      pendingRevenue: pending.totalRevenue,
      pending: {
        total: pending.totalRevenue,
        sources: {
          BATTLE_PASS: pending.sourceTotals.BATTLE_PASS.revenue,
          ROYAL_COIN: pending.sourceTotals.ROYAL_COIN.revenue
        }
      },
      refundedRevenue: refunded.totalRevenue,
      refunds: {
        total: refunded.totalRevenue,
        sources: {
          BATTLE_PASS: refunded.sourceTotals.BATTLE_PASS.revenue,
          ROYAL_COIN: refunded.sourceTotals.ROYAL_COIN.revenue
        }
      },
      chargebackRevenue: chargeback.totalRevenue,
      chargebacks: {
        total: chargeback.totalRevenue,
        sources: {
          BATTLE_PASS: chargeback.sourceTotals.BATTLE_PASS.revenue,
          ROYAL_COIN: chargeback.sourceTotals.ROYAL_COIN.revenue
        }
      },
      sources: serializeSourceTotals(approved.sourceTotals, approved.totalRevenue)
    };
  }

  async getSources(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const approvedPayments = await prisma.payment.findMany({
      where: paymentWhere(period, approvedPaymentStatuses, "approvedAt"),
      select: {
        amountCents: true,
        order: {
          select: {
            packageCode: true,
            packageName: true,
            rewardType: true,
            rewardAmount: true,
            metadata: true
          }
        }
      }
    });
    const approved = summarizePayments(approvedPayments);

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      items: buildSourceItems(approved.sourceTotals, approved.totalRevenue)
    };
  }

  async getRoyalCoinPackages(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const status = input.status ?? "APPROVED";
    const statuses = paymentStatusesByFilter[status];
    const dateField = status === "APPROVED"
      ? "approvedAt"
      : status === "PENDING"
        ? "createdAt"
        : "updatedAt";
    const [summary, byPackage] = await prisma.$transaction([
      prisma.payment.aggregate({
        where: {
          ...paymentWhere(period, statuses, dateField),
          order: {
            ...financeSourceFilter(),
            rewardType: { in: ["AP", "ROYAL_COIN"] }
          }
        },
        _sum: { amountCents: true },
        _count: { _all: true }
      }),
      prisma.payment.groupBy({
        by: ["orderId"],
        where: {
          ...paymentWhere(period, statuses, dateField),
          order: {
            ...financeSourceFilter(),
            rewardType: { in: ["AP", "ROYAL_COIN"] }
          }
        },
        _sum: { amountCents: true },
        _count: { _all: true }
      })
    ]);
    const orders = byPackage.length > 0
      ? await prisma.order.findMany({
          where: { id: { in: byPackage.map((row) => row.orderId) } },
          select: {
            id: true,
            packageCode: true,
            packageName: true,
            amountCents: true,
            rewardAmount: true,
            rewardType: true,
            metadata: true
          }
        })
      : [];
    const orderById = new Map(orders.map((order) => [order.id, order]));
    const packageMap = new Map<
      string,
      {
        productCode: string;
        productName: string;
        unitAmount: number;
        royalCoinAmount: number;
        sales: number;
        revenue: number;
      }
    >();

    for (const row of byPackage) {
      const order = orderById.get(row.orderId);

      if (!order || normalizeFinanceRevenueSource(order) !== "ROYAL_COIN") {
        continue;
      }

      const current = packageMap.get(order.packageCode) ?? {
        productCode: order.packageCode,
        productName: order.packageName,
        unitAmount: order.amountCents,
        royalCoinAmount: order.rewardAmount,
        sales: 0,
        revenue: 0
      };

      current.sales += row._count._all;
      current.revenue += row._sum.amountCents ?? 0;
      packageMap.set(order.packageCode, current);
    }

    const totalRoyalCoinRevenue = summary._sum.amountCents ?? 0;
    const totalRoyalCoinSales = summary._count._all;
    const totalSummary = await this.getSummary(input);

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      totalRoyalCoinRevenue,
      totalRoyalCoinSales,
      items: [...packageMap.values()]
        .sort((a, b) => b.revenue - a.revenue || a.productCode.localeCompare(b.productCode))
        .map((item) => ({
          ...item,
          ticket: calculateAverageTicket(item.revenue, item.sales),
          royalCoinSharePercentage: calculateSharePercentage(item.revenue, totalRoyalCoinRevenue),
          totalRevenueSharePercentage: calculateSharePercentage(item.revenue, totalSummary.totalRevenue)
        }))
    };
  }

  async getTransactions(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const status = input.status ?? "APPROVED";
    const statuses = paymentStatusesByFilter[status];
    const dateField = status === "APPROVED"
      ? "approvedAt"
      : status === "PENDING"
        ? "createdAt"
        : "updatedAt";
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 50;
    const where = paymentWhere(period, statuses, dateField);
    const [total, payments] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          order: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true
                }
              }
            }
          }
        }
      })
    ]);

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      items: payments.map(mapFinanceTransaction).filter((item) => item !== null),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize))
      }
    };
  }

  async getTimeseries(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const groupBy = input.groupBy ?? "day";
    const dateExpression = groupBy === "day"
      ? Prisma.sql`to_char(p."approved_at" AT TIME ZONE ${FINANCE_TIMEZONE}, 'YYYY-MM-DD')`
      : Prisma.sql`to_char(p."approved_at" AT TIME ZONE ${FINANCE_TIMEZONE}, 'YYYY-MM')`;
    const rows = await prisma.$queryRaw<Array<{
      period_key: string;
      source: FinanceRevenueSource;
      revenue: bigint | number | null;
      transactions: bigint | number;
    }>>(Prisma.sql`
      SELECT
        ${dateExpression} AS "period_key",
        CASE
          WHEN COALESCE(o."metadata"->>'revenueSource', o."metadata"->>'financeSource') = 'BATTLE_PASS'
            THEN 'BATTLE_PASS'
          WHEN COALESCE(o."metadata"->>'revenueSource', o."metadata"->>'financeSource') = 'ROYAL_COIN'
            THEN 'ROYAL_COIN'
          WHEN o."package_id" ILIKE 'battle-pass%' OR
               o."package_id" ILIKE 'battle_pass%' OR
               o."package_id" ILIKE 'bp-%' OR
               o."package_id" ILIKE 'bp_%' OR
               o."reward_type" = 'BATTLE_PASS'
            THEN 'BATTLE_PASS'
          WHEN o."reward_type" IN ('AP', 'ROYAL_COIN')
            THEN 'ROYAL_COIN'
          ELSE NULL
        END AS "source",
        COALESCE(SUM(p."amount_cents"), 0) AS "revenue",
        COUNT(*) AS "transactions"
      FROM "payments" p
      INNER JOIN "orders" o ON o."id" = p."order_id"
      WHERE p."status" = 'approved'
        AND p."currency" = ${FINANCE_CURRENCY}
        AND p."approved_at" >= ${period.from}
        AND p."approved_at" < ${toExclusiveEnd(period.to)}
        AND COALESCE(o."metadata"->>'revenueSource', o."metadata"->>'financeSource', '') NOT IN ('REWARD_SCALE', 'OTHER')
        AND (
          COALESCE(o."metadata"->>'revenueSource', o."metadata"->>'financeSource') IN ('BATTLE_PASS', 'ROYAL_COIN') OR
          o."package_id" ILIKE 'battle-pass%' OR
          o."package_id" ILIKE 'battle_pass%' OR
          o."package_id" ILIKE 'bp-%' OR
          o."package_id" ILIKE 'bp_%' OR
          o."reward_type" IN ('AP', 'ROYAL_COIN', 'BATTLE_PASS')
        )
      GROUP BY 1, 2
      ORDER BY "period_key" ASC
    `);
    const byPeriod = new Map<
      string,
      {
        date: string;
        totalRevenue: number;
        transactions: number;
        sources: Record<FinanceRevenueSource, number>;
      }
    >();

    for (const row of rows) {
      const item = byPeriod.get(row.period_key) ?? {
        date: row.period_key,
        totalRevenue: 0,
        transactions: 0,
        sources: {
          BATTLE_PASS: 0,
          ROYAL_COIN: 0
        }
      };
      const revenue = Number(row.revenue ?? 0);
      const transactions = Number(row.transactions ?? 0);

      item.sources[row.source] += revenue;
      item.totalRevenue += revenue;
      item.transactions += transactions;
      byPeriod.set(row.period_key, item);
    }

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      groupBy,
      items: [...byPeriod.values()]
    };
  }

  async getIntegrity(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const approvedWhere = {
      status: "approved",
      currency: FINANCE_CURRENCY,
      ...dateRangeWhere(period, "approvedAt")
    } satisfies Prisma.PaymentWhereInput;
    const [
      approvedPayments,
      missingProductCode,
      royalCoinMissingAmount,
      rewardScaleFinancialRecords,
      duplicateExternalPayments
    ] = await Promise.all([
      prisma.payment.findMany({
        where: approvedWhere,
        select: {
          provider: true,
          providerPaymentId: true,
          order: {
            select: {
              packageCode: true,
              packageName: true,
              rewardType: true,
              rewardAmount: true,
              metadata: true
            }
          }
        }
      }),
      prisma.order.count({
        where: {
          createdAt: { gte: period.from, lt: toExclusiveEnd(period.to) },
          packageCode: ""
        }
      }),
      prisma.order.count({
        where: {
          createdAt: { gte: period.from, lt: toExclusiveEnd(period.to) },
          rewardType: { in: ["AP", "ROYAL_COIN"] },
          rewardAmount: { lte: 0 }
        }
      }),
      prisma.order.count({
        where: {
          createdAt: { gte: period.from, lt: toExclusiveEnd(period.to) },
          OR: [
            { metadata: { path: ["revenueSource"], equals: "REWARD_SCALE" } },
            { metadata: { path: ["financeSource"], equals: "REWARD_SCALE" } }
          ]
        }
      }),
      prisma.$queryRaw<Array<{ duplicates: bigint }>>(Prisma.sql`
        SELECT COALESCE(SUM(group_count - 1), 0) AS "duplicates"
        FROM (
          SELECT COUNT(*) AS group_count
          FROM "payments"
          WHERE "provider_payment_id" IS NOT NULL
            AND "created_at" >= ${period.from}
            AND "created_at" < ${toExclusiveEnd(period.to)}
          GROUP BY "provider", "provider_payment_id"
          HAVING COUNT(*) > 1
        ) duplicates
      `)
    ]);
    const unclassifiedApprovedPayments = approvedPayments.filter(
      (payment) => !normalizeFinanceRevenueSource(payment.order)
    ).length;
    const issues = {
      unclassifiedApprovedPayments,
      rewardScaleFinancialRecords,
      missingProductCode,
      royalCoinMissingAmount,
      duplicateExternalPayments: Number(duplicateExternalPayments[0]?.duplicates ?? 0)
    };
    const healthy = Object.values(issues).every((value) => value === 0);

    return {
      period: buildPeriodResponse(period),
      healthy,
      issues
    };
  }

  async getLegacyMonthlyRevenue(month: number, year: number) {
    const summary = await this.getSummary({ month, year });
    const packages = await this.getRoyalCoinPackages({ month, year });

    return {
      month,
      year,
      totalRevenue: summary.totalRevenue,
      orderCount: summary.approvedTransactions,
      byPackage: packages.items.map((item) => ({
        packageCode: item.productCode,
        packageName: item.productName,
        quantity: item.sales,
        revenue: item.revenue
      })),
      finance: summary
    };
  }
}

export const financeService = new FinanceService();
