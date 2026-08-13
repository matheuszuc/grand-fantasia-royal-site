import type { FastifyReply, FastifyRequest } from "fastify";

import { ordersService } from "./orders.service.js";

// [Reembolso 40% do beta] Consulta agregada, somente leitura: total de Royal Coin
// comprado e total em reais efetivamente pago por usuario. Nao calcula percentual
// de reembolso nem credita nada — e so base para o calculo manual do admin.
export async function getAdminOrdersPurchaseTotalsController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const users = await ordersService.getRoyalCoinPurchaseTotals();

  reply.send({ users });
}
