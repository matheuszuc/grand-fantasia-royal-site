import type { FastifyReply, FastifyRequest } from "fastify";

import { env } from "../config/env.js";
import { AppError } from "../utils/safe-error.js";

// Durante o beta a Escala de Recompensas nao existe (REWARD_SCALE_ENABLED=false):
// os endpoints publicos/autenticados falham fechado com 404 antes de qualquer outra
// verificacao (CSRF, auth), sem expor a feature via chamada direta a API mesmo com o
// menu escondido no frontend. Nao afeta as rotas admin (/admin/rewards/*) - a
// ferramenta externa continua podendo configurar a Escala enquanto ela fica oculta
// dos jogadores.
export async function requireRewardScaleEnabled(_request: FastifyRequest, _reply: FastifyReply) {
  if (!env.REWARD_SCALE_ENABLED) {
    throw new AppError(404, "NOT_FOUND", "Recurso nao encontrado.");
  }
}
