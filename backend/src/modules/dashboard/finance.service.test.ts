import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calculateAverageTicket,
  calculateSharePercentage,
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
