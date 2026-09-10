import assert from "node:assert/strict";
import test from "node:test";

import { createOrderSchema } from "./orders.schemas.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { readFile } from "node:fs/promises";

test("novo pedido aceita somente o pacote e rejeita CPF legado", () => {
  assert.deepEqual(createOrderSchema.parse({ packageCode: "royal_coin_1600" }), {
    packageCode: "royal_coin_1600"
  });
  assert.equal(
    createOrderSchema.safeParse({ packageCode: "royal_coin_1600", cpfCnpj: "12345678901" }).success,
    false
  );
});

test("idempotencia de novos pedidos depende do pacote, sem CPF", () => {
  const context = {
    scope: "order_create",
    userId: "user-1",
    method: "POST",
    path: "/orders"
  };
  const request = createOrderSchema.parse({ packageCode: "royal_coin_1600" });
  const first = hashRequest({ ...context, body: request });
  const replay = hashRequest({ ...context, body: createOrderSchema.parse({ packageCode: "royal_coin_1600" }) });
  const otherPackage = hashRequest({
    ...context,
    body: createOrderSchema.parse({ packageCode: "royal_coin_2700" })
  });

  assert.equal(first, replay);
  assert.notEqual(first, otherPackage);
});

test("checkout e criacao Woovi nao recebem nem encaminham CPF", async () => {
  const [storePage, storeApi, orderService, wooviService] = await Promise.all([
    readFile(new URL("../../../../src/pages/UserStore.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../../../src/features/store/services/storeApi.ts", import.meta.url), "utf8"),
    readFile(new URL("./orders.service.ts", import.meta.url), "utf8"),
    readFile(new URL("../payments/providers/woovi/woovi-pix.service.ts", import.meta.url), "utf8")
  ]);

  for (const source of [storePage, storeApi, orderService]) {
    assert.doesNotMatch(source, /cpf|taxID/i);
  }
  assert.match(wooviService, /body: \{ value: input\.amountCents, correlationID: input\.orderId \}/);
});
