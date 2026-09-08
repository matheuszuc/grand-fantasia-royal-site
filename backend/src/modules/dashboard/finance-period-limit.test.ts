import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import { MAX_FINANCE_PERIOD_DAYS, resolvePeriod } from "./finance.service.js";

function expectRejection(input: Parameters<typeof resolvePeriod>[0]) {
  try {
    resolvePeriod(input);
    return null;
  } catch (error) {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 400);
    return error;
  }
}

// Item 6 — fetchFinancePayments materializa em memoria todos os pagamentos do
// periodo, e from/to vinham da query string sem teto. Um intervalo gigante
// repetido (?from=2000-01-01&to=2100-01-01) carregava a tabela inteira e
// esgotava a heap.
test("periodo financeiro gigante e recusado antes de tocar o banco", () => {
  const error = expectRejection({ from: "2000-01-01", to: "2100-01-01" });
  assert.ok(error, "intervalo de um seculo deveria ser recusado");
  assert.match(error.message, /muito longo/i);

  // `to` sozinho abre o periodo em 1970 — o mesmo scan ilimitado.
  assert.ok(expectRejection({ to: "2100-01-01" }));
});

test("periodos de relatorio reais continuam funcionando", () => {
  // Consulta mensal, o uso normal do painel.
  const monthly = resolvePeriod({ from: "2026-09-01", to: "2026-09-30" });
  assert.ok(monthly.from < monthly.to);

  // Um ano fechado ainda cabe dentro do teto.
  const yearly = resolvePeriod({ from: "2026-01-01", to: "2026-12-31" });
  assert.ok(yearly.from < yearly.to);

  // Sem from/to o periodo vem do mes corrente e nao passa pelo teto.
  const currentMonth = resolvePeriod({});
  assert.ok(currentMonth.from < currentMonth.to);

  // O teto e o documentado.
  assert.equal(MAX_FINANCE_PERIOD_DAYS, 366);
});

test("periodo invertido continua sendo recusado", () => {
  const error = expectRejection({ from: "2026-09-30", to: "2026-09-01" });
  assert.ok(error);
  assert.match(error.message, /invalido/i);
});
