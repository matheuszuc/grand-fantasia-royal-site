import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

import { prisma } from "../../database/prisma.js";
import {
  calculateAverageTicket,
  calculateSharePercentage,
  financeService,
  mapFinanceTransaction,
  normalizeFinanceRevenueSource
} from "./finance.service.js";

const royalCoinOrder = {
  packageCode: "ap_1000",
  packageName: "1.000 Royal Coin",
  rewardType: "AP",
  rewardAmount: 1000,
  metadata: null
};

describe("finance revenue source normalization", () => {
  it("classifica compras de Royal Coin como ROYAL_COIN", () => {
    assert.equal(normalizeFinanceRevenueSource(royalCoinOrder), "ROYAL_COIN");
  });

  it("classifica pedidos de Passe de Batalha como BATTLE_PASS por codigo de produto", () => {
    assert.equal(
      normalizeFinanceRevenueSource({
        packageCode: "battle-pass-premium",
        packageName: "Passe de Batalha Premium",
        rewardType: "BATTLE_PASS",
        rewardAmount: 1,
        metadata: null
      }),
      "BATTLE_PASS"
    );
  });

  it("nao trata REWARD_SCALE como fonte financeira principal", () => {
    assert.equal(
      normalizeFinanceRevenueSource({
        ...royalCoinOrder,
        metadata: {
          revenueSource: "REWARD_SCALE"
        }
      }),
      null
    );
  });

  it("nao cria categoria OTHER na classificacao financeira", () => {
    assert.equal(
      normalizeFinanceRevenueSource({
        ...royalCoinOrder,
        metadata: {
          financeSource: "OTHER"
        }
      }),
      null
    );
  });
});

describe("finance calculations", () => {
  it("calcula ticket medio em centavos sem ponto flutuante", () => {
    assert.equal(calculateAverageTicket(10_001, 3), 3333);
  });

  it("retorna ticket medio zero quando nao ha venda", () => {
    assert.equal(calculateAverageTicket(10_001, 0), 0);
  });

  it("calcula percentual com duas casas", () => {
    assert.equal(calculateSharePercentage(720_000, 1_854_000), 38.83);
  });

  it("retorna percentual zero para total vazio", () => {
    assert.equal(calculateSharePercentage(10, 0), 0);
  });
});

describe("consistencia entre endpoints financeiros para uma venda real aprovada", () => {
  it("summary, sources, transactions, dashboard/revenue e timeseries contabilizam a MESMA venda, nenhum retornando zero enquanto outro acerta", async () => {
    const user = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Teste Consistencia Financeira",
        email: `teste-financeiro-${randomUUID()}@example.com`,
        emailNormalized: `teste-financeiro-${randomUUID()}@example.com`,
        passwordHash: "hash",
        status: "active",
        emailVerifiedAt: new Date()
      }
    });

    const now = new Date();
    const approvedAt = now;
    // Janela ampla (mes corrente) para evitar problemas de precisao com a
    // coluna approved_at, que e "timestamp without time zone" com a sessao
    // do Postgres configurada para America/Sao_Paulo (uma janela de poucos
    // segundos ao redor de "now" pode nao bater com o instante persistido
    // por causa da conversao de fuso horario). O mes inteiro tem folga
    // suficiente e e o mesmo default usado pelos endpoints reais.
    const input = { month: now.getUTCMonth() + 1, year: now.getUTCFullYear() };

    const before = await Promise.all([
      financeService.getSummary(input),
      financeService.getSources(input),
      financeService.getTransactions(input),
      financeService.getRoyalCoinPackages(input),
      financeService.getTimeseries({ ...input, groupBy: "day" })
    ]);
    const [summaryBefore, sourcesBefore, transactionsBefore, packagesBefore, timeseriesBefore] = before;
    const royalCoinBefore = sourcesBefore.items.find((item) => item.source === "ROYAL_COIN");
    const timeseriesRevenueBefore = timeseriesBefore.items.reduce((sum, item) => sum + item.totalRevenue, 0);
    const timeseriesTransactionsBefore = timeseriesBefore.items.reduce((sum, item) => sum + item.transactions, 0);

    // Metadata contendo APENAS a chave "revenueSource" (sem "financeSource"),
    // exatamente como o fluxo real de checkout grava. Esse era o cenario que
    // fazia o antigo filtro Prisma (NOT em cima de metadata.path ausente)
    // excluir silenciosamente o pagamento das queries de summary/sources/
    // transactions/dashboard-revenue, enquanto o timeseries (baseado em
    // COALESCE) continuava correto.
    const order = await prisma.order.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        orderNumber: `TEST-FIN-${randomUUID()}`,
        status: "paid",
        packageCode: "royal_coin_1000",
        packageName: "1.000 Royal Coin",
        amountCents: 6000,
        currency: "BRL",
        rewardType: "AP",
        rewardAmount: 1000,
        metadata: { revenueSource: "ROYAL_COIN" },
        paidAt: approvedAt
      }
    });

    const payment = await prisma.payment.create({
      data: {
        id: randomUUID(),
        orderId: order.id,
        userId: user.id,
        status: "approved",
        provider: "woovi",
        providerPaymentId: `test-consistency-${randomUUID()}`,
        amountCents: 6000,
        currency: "BRL",
        approvedAt
      }
    });

    try {
      const [summary, sources, transactions, packages, timeseries] = await Promise.all([
        financeService.getSummary(input),
        financeService.getSources(input),
        financeService.getTransactions(input),
        financeService.getRoyalCoinPackages(input),
        financeService.getTimeseries({ ...input, groupBy: "day" })
      ]);

      const timeseriesRevenue = timeseries.items.reduce((sum, item) => sum + item.totalRevenue, 0);
      const timeseriesTransactions = timeseries.items.reduce((sum, item) => sum + item.transactions, 0);
      const timeseriesRevenueDelta = timeseriesRevenue - timeseriesRevenueBefore;
      const timeseriesTransactionsDelta = timeseriesTransactions - timeseriesTransactionsBefore;

      assert.equal(timeseriesRevenueDelta, 6000, "timeseries deve refletir a venda de teste");
      assert.equal(timeseriesTransactionsDelta, 1);

      assert.equal(
        summary.totalRevenue - summaryBefore.totalRevenue,
        timeseriesRevenueDelta,
        "summary.totalRevenue deve bater com o delta do timeseries"
      );
      assert.equal(summary.approvedTransactions - summaryBefore.approvedTransactions, timeseriesTransactionsDelta);
      assert.equal(
        summary.sources.ROYAL_COIN.revenue - summaryBefore.sources.ROYAL_COIN.revenue,
        6000
      );

      const royalCoinSourceItem = sources.items.find((item) => item.source === "ROYAL_COIN");
      assert.equal(
        (royalCoinSourceItem?.revenue ?? 0) - (royalCoinBefore?.revenue ?? 0),
        timeseriesRevenueDelta,
        "sources deve bater com o delta do timeseries"
      );

      assert.equal(
        transactions.pagination.total - transactionsBefore.pagination.total,
        timeseriesTransactionsDelta,
        "transactions deve bater com o delta do timeseries"
      );
      const matchingTransaction = transactions.items.find((item) => item.orderId === order.id);
      assert.ok(matchingTransaction, "transacao de teste deve aparecer em getTransactions");
      assert.equal(matchingTransaction?.amount, 6000);

      assert.equal(
        packages.totalRoyalCoinRevenue - packagesBefore.totalRoyalCoinRevenue,
        timeseriesRevenueDelta,
        "dashboard/revenue (getRoyalCoinPackages) deve bater com o delta do timeseries"
      );
      assert.equal(
        packages.totalRoyalCoinSales - packagesBefore.totalRoyalCoinSales,
        timeseriesTransactionsDelta
      );
    } finally {
      await prisma.order.update({ where: { id: order.id }, data: { paymentId: null } });
      await prisma.payment.delete({ where: { id: payment.id } });
      await prisma.order.delete({ where: { id: order.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
  });
});

describe("finance transaction serialization", () => {
  it("mantem pedido historico do Inter legivel para auditoria financeira", () => {
    const mapped = mapFinanceTransaction({
      id: "payment-inter-history",
      orderId: "order-inter-history",
      status: "approved",
      provider: "inter",
      providerPaymentId: "inter-historical-txid",
      amountCents: 2500,
      currency: "BRL",
      approvedAt: new Date("2026-07-01T03:00:00.000Z"),
      refundedAt: null,
      createdAt: new Date("2026-07-01T02:59:00.000Z"),
      updatedAt: new Date("2026-07-01T03:00:00.000Z"),
      order: {
        id: "order-inter-history",
        orderNumber: "SU-INTER-1",
        amountCents: 2500,
        currency: "BRL",
        status: "paid",
        paidAt: new Date("2026-07-01T03:00:00.000Z"),
        user: { id: "user-id", name: "Jogador", email: "jogador@example.com" },
        ...royalCoinOrder
      }
    });

    assert.equal(mapped?.provider, "inter");
    assert.equal(mapped?.externalPaymentId, "inter-historical-txid");
    assert.equal(mapped?.status, "APPROVED");
  });

  it("retorna transacao normalizada de Royal Coin com pacote e quantidade", () => {
    const mapped = mapFinanceTransaction({
      id: "payment-id",
      orderId: "order-id",
      status: "approved",
      provider: "asaas",
      providerPaymentId: "pay_123",
      amountCents: 1000,
      currency: "BRL",
      approvedAt: new Date("2026-07-01T03:00:00.000Z"),
      refundedAt: null,
      createdAt: new Date("2026-07-01T02:59:00.000Z"),
      updatedAt: new Date("2026-07-01T03:00:00.000Z"),
      order: {
        id: "order-id",
        orderNumber: "SU-123",
        amountCents: 1000,
        currency: "BRL",
        status: "paid",
        paidAt: new Date("2026-07-01T03:00:00.000Z"),
        user: {
          id: "user-id",
          name: "Jogador",
          email: "jogador@example.com"
        },
        ...royalCoinOrder
      }
    });

    assert.equal(mapped?.source, "ROYAL_COIN");
    assert.equal(mapped?.sourceLabel, "Compra de Royal Coin");
    assert.equal(mapped?.productCode, "ap_1000");
    assert.equal(mapped?.royalCoinAmount, 1000);
    assert.equal(mapped?.status, "APPROVED");
  });

  it("omite transacao financeira de Escala classificada como REWARD_SCALE", () => {
    const mapped = mapFinanceTransaction({
      id: "payment-id",
      orderId: "order-id",
      status: "approved",
      provider: "asaas",
      providerPaymentId: "pay_123",
      amountCents: 1000,
      currency: "BRL",
      approvedAt: new Date("2026-07-01T03:00:00.000Z"),
      refundedAt: null,
      createdAt: new Date("2026-07-01T02:59:00.000Z"),
      updatedAt: new Date("2026-07-01T03:00:00.000Z"),
      order: {
        id: "order-id",
        orderNumber: "SU-123",
        amountCents: 1000,
        currency: "BRL",
        status: "paid",
        paidAt: new Date("2026-07-01T03:00:00.000Z"),
        user: {
          id: "user-id",
          name: "Jogador",
          email: "jogador@example.com"
        },
        ...royalCoinOrder,
        metadata: {
          revenueSource: "REWARD_SCALE"
        }
      }
    });

    assert.equal(mapped, null);
  });
});
