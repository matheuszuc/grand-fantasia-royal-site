import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { authService } from "../auth/auth.service.js";
import { getHeaderValue, idempotencyKeySchema } from "../idempotency/idempotency.utils.js";
import { dailyLoginService } from "./daily-login.service.js";
import {
  dailyLoginClaimParamsSchema,
  dailyLoginEmptyBodySchema
} from "./daily-login.schemas.js";

function getRequestInfo(request: FastifyRequest) {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id,
    method: request.method,
    path: request.routeOptions.url ?? request.url
  };
}

async function getVerifiedUser(request: FastifyRequest) {
  const user = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  await authService.requireVerifiedUser(user, getRequestInfo(request));

  return user;
}

export async function postDailyLoginVisitController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  dailyLoginEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  const status = await dailyLoginService.registerVisit(user.id);

  reply.send(status);
}

export async function getDailyLoginStatusController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  dailyLoginEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  const status = await dailyLoginService.getStatus(user.id);

  reply.send(status);
}

export async function postDailyLoginClaimController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = await getVerifiedUser(request);
  const params = dailyLoginClaimParamsSchema.parse(request.params);
  dailyLoginEmptyBodySchema.parse(request.body ?? {});
  const idempotencyKey = idempotencyKeySchema.parse(
    getHeaderValue(request.headers["idempotency-key"])
  );
  const result = await dailyLoginService.claimReward({
    userId: user.id,
    day: params.day,
    idempotencyKey,
    requestInfo: getRequestInfo(request)
  });

  reply.status(201).send(result);
}
