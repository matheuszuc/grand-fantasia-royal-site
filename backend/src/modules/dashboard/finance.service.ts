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

export const MAX_FINANCE_PERIOD_DAYS = 366;
const MAX_FINANCE_PERIOD_MS = MAX_FINANCE_PERIOD_DAYS * 24 * 60 * 60 * 1000;

export function resolvePeriod(input: FinanceQueryInput = {}) {
  const timezone = assertTimezone(input.timezone);

  if (input.from || input.to) {
    const from = input.from ? parseDateBoundary(input.from, false) : new Date(0);
    const to = input.to ? parseDateBoundary(input.to, true) : new Date();

    if (from > to) {
      throw new AppError(400, "BAD_REQUEST", "Periodo financeiro invalido.");
    }

    // fetchFinancePayments materializa em memoria todos os pagamentos do periodo.
    // Sem um teto, ?from=2000-01-01&to=2100-01-01 repetido carrega a tabela
    // inteira e esgota a heap. O teto de um ano cobre qualquer relatorio real
    // (o consumo normal e mensal) e torna a requisicao limitada por construcao.
    if (to.getTime() - from.getTime() > MAX_FINANCE_PERIOD_MS) {
      throw new AppError(
        400,
        "BAD_REQUEST",
        "Periodo financeiro muito longo (maximo de 366 dias por consulta)."
      );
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

/**
 * Classification CASE expression shared by every finance query.
 *
 * IMPORTANT: this expression (and financeClassificationInclusionSql below) is
 * the single source of truth for "what counts as finance revenue and under
 * which source". It intentionally mirrors, field for field, the SQL used to
 * be the *only* correct implementation (the timeseries query). Do not
 * reimplement this logic with Prisma's structured JSON `path`/`NOT` filters:
 * when a JSON key referenced by `path` is absent from a row's metadata,
 * Postgres' `#>>` extraction returns SQL NULL, and `NOT (NULL = x)` is NULL
 * (not TRUE) under three-valued logic - such a row silently drops out of the
 * result set even though it should have matched. That bug previously made
 * summary/sources/transactions/dashboard-revenue return zero for real
 * approved sales whose metadata only had `revenueSource` (no
 * `financeSource` key, or vice-versa), while the timeseries query - built on
 * COALESCE with a safe default - returned the correct totals for the exact
 * same rows. Keep all finance revenue queries on this raw-SQL fragment.
 */
function financeClassificationCase() {
  return Prisma.sql`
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
    END
  `;
}

/** Boolean inclusion condition matching financeClassificationCase(). See its docs above. */
function financeClassificationInclusionSql() {
  return Prisma.sql`
    COALESCE(o."metadata"->>'revenueSource', o."metadata"->>'financeSource', '') NOT IN ('REWARD_SCALE', 'OTHER')
    AND (
      COALESCE(o."metadata"->>'revenueSource', o."metadata"->>'financeSource') IN ('BATTLE_PASS', 'ROYAL_COIN') OR
      o."package_id" ILIKE 'battle-pass%' OR
      o."package_id" ILIKE 'battle_pass%' OR
      o."package_id" ILIKE 'bp-%' OR
      o."package_id" ILIKE 'bp_%' OR
      o."reward_type" IN ('AP', 'ROYAL_COIN', 'BATTLE_PASS')
    )
  `;
}

type FinancePaymentRow = {
  payment_id: string;
  order_id: string;
  order_number: string;
  payment_status: string;
  provider: string;
  provider_payment_id: string | null;
  amount_cents: number;
  original_amount_cents: number | null;
  discount_cents: number;
  currency: string;
  approved_at: Date | null;
  refunded_at: Date | null;
  created_at: Date;
  updated_at: Date;
  package_code: string;
  package_name: string;
  reward_type: string;
  reward_amount: number;
  metadata: unknown;
  user_id: string;
  user_name: string;
  user_email: string;
  source: FinanceRevenueSource;
};

const dateColumnByField = {
  approvedAt: Prisma.raw(`p."approved_at"`),
  createdAt: Prisma.raw(`p."created_at"`),
  updatedAt: Prisma.raw(`p."updated_at"`)
} as const;

function financePaymentScope(period: ReturnType<typeof resolvePeriod>, statuses: readonly string[], dateField: keyof typeof dateColumnByField) {
  return Prisma.sql`FROM "payments" p
    INNER JOIN "orders" o ON o."id" = p."order_id"
    INNER JOIN "users" u ON u."id" = o."user_id"
    WHERE p."status" IN (${Prisma.join([...statuses])}) AND p."currency" = ${FINANCE_CURRENCY}
      AND ${dateColumnByField[dateField]} >= ${period.from}
      AND ${dateColumnByField[dateField]} < ${toExclusiveEnd(period.to)}
      AND ${financeClassificationInclusionSql()}`;
}

async function aggregateFinancePayments(period: ReturnType<typeof resolvePeriod>, statuses: readonly string[], dateField: keyof typeof dateColumnByField) {
  // Receita = valor efetivamente pago (p.amount_cents). Desconto de cupom fica a parte.
  const rows = await prisma.$queryRaw<Array<{ source: FinanceRevenueSource; revenue: bigint; transactions: bigint; discount: bigint | null; discounted: bigint }>>(Prisma.sql`
    SELECT ${financeClassificationCase()} AS source, SUM(p."amount_cents") AS revenue, COUNT(*) AS transactions,
      SUM(o."discount_cents") AS discount, COUNT(*) FILTER (WHERE o."coupon_id" IS NOT NULL) AS discounted
    ${financePaymentScope(period, statuses, dateField)} GROUP BY 1`);
  const sourceTotals = toSourceTotals();
  let totalRevenue = 0;
  let transactions = 0;
  let totalDiscount = 0;
  let discountedTransactions = 0;
  for (const row of rows) {
    sourceTotals[row.source] = { revenue: Number(row.revenue), transactions: Number(row.transactions) };
    totalRevenue += Number(row.revenue);
    transactions += Number(row.transactions);
    totalDiscount += Number(row.discount ?? 0);
    discountedTransactions += Number(row.discounted);
  }
  return { sourceTotals, totalRevenue, transactions, totalDiscount, discountedTransactions };
}

async function fetchFinancePayments(
  period: ReturnType<typeof resolvePeriod>,
  statuses: readonly string[],
  dateField: "approvedAt" | "createdAt" | "updatedAt",
  page: number, pageSize: number
): Promise<FinancePaymentRow[]> {
  return prisma.$queryRaw<FinancePaymentRow[]>(Prisma.sql`
    SELECT
      p."id" AS payment_id,
      p."order_id" AS order_id,
      o."order_number" AS order_number,
      p."status" AS payment_status,
      p."provider" AS provider,
      p."provider_payment_id" AS provider_payment_id,
      p."amount_cents" AS amount_cents,
      o."original_amount_cents" AS original_amount_cents,
      o."discount_cents" AS discount_cents,
      p."currency" AS currency,
      p."approved_at" AS approved_at,
      p."refunded_at" AS refunded_at,
      p."created_at" AS created_at,
      p."updated_at" AS updated_at,
      o."package_id" AS package_code,
      o."package_name" AS package_name,
      o."reward_type" AS reward_type,
      o."reward_amount" AS reward_amount,
      o."metadata" AS metadata,
      u."id" AS user_id,
      u."name" AS user_name,
      u."email" AS user_email,
      ${financeClassificationCase()} AS source
    ${financePaymentScope(period, statuses, dateField)}
    ORDER BY p."created_at" DESC, p."id" DESC
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `);
}

function financePaymentRowToOrderSnapshot(row: FinancePaymentRow): OrderSnapshot {
  return {
    packageCode: row.package_code,
    packageName: row.package_name,
    rewardType: row.reward_type,
    rewardAmount: row.reward_amount,
    metadata: row.metadata
  };
}

function financePaymentRowToTransaction(row: FinancePaymentRow) {
  const order = financePaymentRowToOrderSnapshot(row);
  const source = row.source;

  return {
    orderId: row.order_id,
    orderNumber: row.order_number,
    paymentId: row.payment_id,
    externalPaymentId: row.provider_payment_id,
    source,
    sourceLabel: sourceLabels[source],
    productCode: row.package_code,
    productName: row.package_name,
    amount: row.amount_cents,
    originalAmount: row.original_amount_cents,
    discountAmount: row.discount_cents,
    royalCoinAmount: source === "ROYAL_COIN" ? row.reward_amount : null,
    status: normalizeStatus(row.payment_status),
    provider: row.provider,
    currency: row.currency,
    user: {
      id: row.user_id,
      name: row.user_name,
      email: row.user_email
    },
    createdAt: row.created_at.toISOString(),
    approvedAt: row.approved_at?.toISOString() ?? null,
    refundedAt: row.refunded_at?.toISOString() ?? null
  };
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
    page: parsePositiveInt(getQueryString(query, "page"), 1, 1, 1000),
    pageSize: parsePositiveInt(getQueryString(query, "pageSize"), 50, 10, 100),
    status: status as FinanceStatusFilter | undefined
  };
}

export class FinanceService {
  async getSummary(input: FinanceQueryInput = {}) {
    const period = resolvePeriod(input);
    const [approved, pending, refunded, chargeback] =
      await Promise.all([
        aggregateFinancePayments(period, approvedPaymentStatuses, "approvedAt"),
        aggregateFinancePayments(period, pendingPaymentStatuses, "createdAt"),
        aggregateFinancePayments(period, refundedPaymentStatuses, "updatedAt"),
        aggregateFinancePayments(period, chargebackPaymentStatuses, "updatedAt")
      ]);

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      totalRevenue: approved.totalRevenue,
      // Cupons: receita acima ja e liquida (valor pago); bruto = pago + desconto.
      couponDiscounts: {
        total: approved.totalDiscount,
        transactions: approved.discountedTransactions,
        grossRevenue: approved.totalRevenue + approved.totalDiscount
      },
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
    const approved = await aggregateFinancePayments(period, approvedPaymentStatuses, "approvedAt");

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
    const packages = await prisma.$queryRaw<Array<{
      productCode: string; productName: string; unitAmount: number; royalCoinAmount: number; sales: bigint; revenue: bigint;
    }>>(Prisma.sql`
      WITH matched AS (
        SELECT o."package_id", o."package_name", o."reward_amount", p."amount_cents", p."created_at", p."id"
        ${financePaymentScope(period, statuses, dateField)} AND ${financeClassificationCase()} = 'ROYAL_COIN'
      ), totals AS (
        SELECT package_id, COUNT(*) AS sales, SUM(amount_cents) AS revenue FROM matched GROUP BY package_id
      ), latest AS (
        SELECT DISTINCT ON (package_id) * FROM matched ORDER BY package_id, created_at DESC, id DESC
      )
      SELECT t.package_id AS "productCode", l.package_name AS "productName", l.amount_cents AS "unitAmount",
        l.reward_amount AS "royalCoinAmount", t.sales, t.revenue
      FROM totals t JOIN latest l USING (package_id) ORDER BY t.revenue DESC, t.package_id LIMIT 1001`);
    if (packages.length > 1000) throw new AppError(400, "BAD_REQUEST", "Reduza o periodo para consultar ate 1000 produtos.");
    const items = packages.map(row => ({ ...row, sales: Number(row.sales), revenue: Number(row.revenue) }));
    const totalRoyalCoinRevenue = items.reduce((sum, row) => sum + row.revenue, 0);
    const totalRoyalCoinSales = items.reduce((sum, row) => sum + row.sales, 0);
    const totalSummary = await this.getSummary(input);

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      totalRoyalCoinRevenue,
      totalRoyalCoinSales,
      items: items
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
    const page = Math.min(1000, Math.max(1, Math.trunc(input.page ?? 1)));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 50)));
    const [pageRows, totals] = await Promise.all([
      fetchFinancePayments(period, statuses, dateField, page, pageSize),
      aggregateFinancePayments(period, statuses, dateField)
    ]);
    const total = totals.transactions;

    return {
      period: buildPeriodResponse(period),
      currency: FINANCE_CURRENCY,
      items: pageRows.map(financePaymentRowToTransaction),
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
        ${financeClassificationCase()} AS "source",
        COALESCE(SUM(p."amount_cents"), 0) AS "revenue",
        COUNT(*) AS "transactions"
      FROM "payments" p
      INNER JOIN "orders" o ON o."id" = p."order_id"
      WHERE p."status" = 'approved'
        AND p."currency" = ${FINANCE_CURRENCY}
        AND p."approved_at" >= ${period.from}
        AND p."approved_at" < ${toExclusiveEnd(period.to)}
        AND ${financeClassificationInclusionSql()}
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
    const [
      approvedPayments,
      missingProductCode,
      royalCoinMissingAmount,
      rewardScaleFinancialRecords,
      duplicateExternalPayments
    ] = await Promise.all([
      prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
        SELECT COUNT(*) AS count FROM "payments" p JOIN "orders" o ON o."id" = p."order_id"
        WHERE p."status" IN (${Prisma.join([...approvedPaymentStatuses])}) AND p."currency" = ${FINANCE_CURRENCY}
          AND p."approved_at" >= ${period.from} AND p."approved_at" < ${toExclusiveEnd(period.to)}
          AND (${financeClassificationInclusionSql()}) IS NOT TRUE`),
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
    const unclassifiedApprovedPayments = Number(approvedPayments[0]?.count ?? 0);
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
