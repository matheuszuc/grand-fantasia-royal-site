import assert from "node:assert/strict";
import { mock } from "node:test";
import test from "node:test";

import { buildApp } from "../../app.js";
import { authService } from "../auth/auth.service.js";

const fakeUser = {
  id: "00000000-0000-0000-0000-000000000201",
  email: "loja-teste@example.com",
  role: "USER",
  status: "active"
};

const expectedPackages = [
  { code: "royal_coin_100", priceCents: 100, upAmount: 100, bonusAmount: 0 },
  { code: "royal_coin_1000", priceCents: 1000, upAmount: 1000, bonusAmount: 0 },
  { code: "royal_coin_1600", priceCents: 1500, upAmount: 1600, bonusAmount: 100 },
  { code: "royal_coin_2700", priceCents: 2500, upAmount: 2700, bonusAmount: 200 },
  { code: "royal_coin_5300", priceCents: 5000, upAmount: 5300, bonusAmount: 300 },
  { code: "royal_coin_10500", priceCents: 10000, upAmount: 10500, bonusAmount: 500 },
  { code: "royal_coin_15750", priceCents: 15000, upAmount: 15750, bonusAmount: 750 },
  { code: "royal_coin_21000", priceCents: 20000, upAmount: 21000, bonusAmount: 1000 },
  { code: "royal_coin_26500", priceCents: 25000, upAmount: 26500, bonusAmount: 1500 },
  { code: "royal_coin_32000", priceCents: 30000, upAmount: 32000, bonusAmount: 2000 }
];

// Retirados na nova temporada: continuam no banco (historico), mas inativos.
const legacyPackageCodes = ["royal_coin_31500", "royal_coin_37000", "royal_coin_44000", "ap_100", "ap_2700", "ap_5300", "ap_10800", "ap_22000", "ap_34000"];

test("GET /api/store/packages retorna exatamente os 10 novos pacotes de Royal Coin", async () => {
  const app = await buildApp();
  const getCurrentUser = mock.method(authService, "getCurrentUser", async () => fakeUser as never);

  try {
    const response = await app.inject({
      method: "GET",
      url: "/api/store/packages"
    });

    assert.equal(response.statusCode, 200);

    const body = response.json();
    const packages = body.packages as Array<{
      code: string;
      priceCents: number;
      upAmount: number;
      bonusAmount: number;
    }>;

    assert.equal(packages.length, 10);
    assert.deepEqual(packages.map((pkg) => pkg.code), expectedPackages.map((pkg) => pkg.code));

    const byCode = new Map(packages.map((pkg) => [pkg.code, pkg]));

    for (const expected of expectedPackages) {
      const actual = byCode.get(expected.code);

      assert.ok(actual, `pacote ${expected.code} nao encontrado`);
      assert.equal(actual?.priceCents, expected.priceCents);
      assert.equal(actual?.upAmount, expected.upAmount);
      assert.equal(actual?.bonusAmount, expected.bonusAmount);
    }

    for (const legacyCode of legacyPackageCodes) {
      assert.ok(!byCode.has(legacyCode), `pacote antigo ${legacyCode} nao deveria mais existir`);
    }
  } finally {
    getCurrentUser.mock.restore();
    await app.close();
  }
});
