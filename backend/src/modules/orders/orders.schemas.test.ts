import assert from "node:assert/strict";
import test from "node:test";

import { listOrdersQuerySchema } from "./orders.schemas.js";

test("paginacao de pedidos aplica defaults e converte query string", () => {
  assert.deepEqual(listOrdersQuerySchema.parse({}), { page: 1, limit: 20 });
  assert.deepEqual(listOrdersQuerySchema.parse({ page: "2", limit: "50" }), {
    page: 2,
    limit: 50
  });
});

test("paginacao rejeita pagina zero e limites excessivos", () => {
  assert.equal(listOrdersQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(listOrdersQuerySchema.safeParse({ limit: "101" }).success, false);
  assert.equal(listOrdersQuerySchema.safeParse({ page: "1", limit: "1" }).success, true);
});
