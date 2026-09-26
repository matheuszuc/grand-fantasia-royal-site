import type { FastifyRequest } from "fastify";

import { sessionCookieName } from "../config/cookies.js";
import { authService } from "../modules/auth/auth.service.js";
import { AppError } from "../utils/safe-error.js";

function getRequestInfo(request: FastifyRequest) {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  };
}

// Cookie-authenticated role dedicated to the small manual reward-purchase panel.
// ADMIN keeps access; REWARD_OPERATOR gets only routes that explicitly use this middleware.
// Existing requireAdmin routes remain ADMIN-only.
export async function requireRewardOperator(request: FastifyRequest) {
  const user = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );

  if (user.role !== "ADMIN" && user.role !== "REWARD_OPERATOR") {
    throw new AppError(403, "FORBIDDEN", "Acesso negado.");
  }

  request.adminUserId = user.id;
}
