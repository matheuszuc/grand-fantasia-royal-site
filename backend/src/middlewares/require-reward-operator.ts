import type { FastifyRequest } from "fastify";

import { sessionCookieName } from "../config/cookies.js";
import { env } from "../config/env.js";
import { authService } from "../modules/auth/auth.service.js";
import { AppError } from "../utils/safe-error.js";

export async function requireRewardOperator(request: FastifyRequest) {
  const user = await authService.getCurrentUser(request.cookies[sessionCookieName], {
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  });
  if ((user.role !== "ADMIN" && user.role !== "REWARD_OPERATOR") ||
      user.status !== "active" ||
      (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerified)) {
    throw new AppError(403, "FORBIDDEN", "Acesso negado.");
  }
  request.adminUserId = user.id;
}
