import assert from "node:assert/strict";
import test from "node:test";

import { buildAdminOrdersWhere } from "./admin.controller.js";
import { adminOrdersQuerySchema } from "./admin.schemas.js";

test("admin orders search matches partial order number, player, email, Pix TXID and Woovi id", () => {
  const query = adminOrdersQuerySchema.parse({ search: "tx-partial" });
  const where = buildAdminOrdersWhere(query);
  assert.deepEqual(where.OR, [
    { orderNumber: { contains: "tx-partial", mode: "insensitive" } },
    { user: { name: { contains: "tx-partial", mode: "insensitive" } } },
    { user: { email: { contains: "tx-partial", mode: "insensitive" } } },
    { payment: { is: { providerTxid: { equals: "tx-partial" } } } },
    { payment: { is: { providerTxid: { startsWith: "tx-partial" } } } },
    { payment: { is: { providerPaymentId: { equals: "tx-partial" } } } },
    { payment: { is: { providerPaymentId: { startsWith: "tx-partial" } } } }
  ]);
});

test("admin orders keeps status, provider, date and pagination filters alongside search", () => {
  const query = adminOrdersQuerySchema.parse({
    search: "order-exact-value",
    status: "paid",
    provider: "woovi",
    dateFrom: "2026-10-01",
    dateTo: "2026-10-10",
    page: "3",
    pageSize: "50"
  });
  const where = buildAdminOrdersWhere(query);
  assert.equal(query.page, 3);
  assert.equal(query.pageSize, 50);
  assert.equal(where.status, "paid");
  assert.deepEqual(where.payment, { is: { provider: "woovi" } });
  assert.deepEqual(where.createdAt, { gte: new Date("2026-10-01"), lte: new Date("2026-10-10T23:59:59.999Z") });
  assert.equal(where.OR?.length, 7);
});

test("admin orders accepts local day boundaries and the held payment filter", () => {
  const query = adminOrdersQuerySchema.parse({
    status: "approved_held",
    dateFrom: "2026-10-10T03:00:00.000Z",
    dateToExclusive: "2026-10-11T03:00:00.000Z"
  });
  const where = buildAdminOrdersWhere(query);
  assert.equal(where.status, "approved_held");
  assert.deepEqual(where.createdAt, {
    gte: new Date("2026-10-10T03:00:00.000Z"),
    lt: new Date("2026-10-11T03:00:00.000Z")
  });
});

test("no search adds no TXID or provider id lookup; admin route remains protected", async () => {
  const where = buildAdminOrdersWhere(adminOrdersQuerySchema.parse({ page: 1, pageSize: 20 }));
  assert.equal(where.OR, undefined);
  const { readFile } = await import("node:fs/promises");
  const routes = await readFile(new URL("./admin.routes.ts", import.meta.url), "utf8");
  assert.match(routes, /app\.get\("\/orders", \{ preHandler: readPreHandler \}, getAdminOrdersController\)/);
});
