import type { FastifyReply, FastifyRequest } from "fastify";

import { env } from "../config/env.js";
import { AppError } from "../utils/safe-error.js";

export async function requireBattlePassPremiumEnabled(
  _request: FastifyRequest,
  _reply: FastifyReply
) {
  if (!env.BATTLE_PASS_PREMIUM_ENABLED) {
    throw new AppError(
      404,
      "BATTLE_PASS_PREMIUM_DISABLED",
      "Passe Premium indisponivel durante o beta."
    );
  }
}
