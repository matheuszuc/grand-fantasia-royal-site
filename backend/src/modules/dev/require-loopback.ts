import type { FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";

export function isLoopbackAddress(address: string) {
  const normalized = address.trim().toLowerCase();
  return (
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1" ||
    normalized === "::ffff:127.0.0.1"
  );
}

export async function requireLoopbackRequest(request: FastifyRequest) {
  if (!isLoopbackAddress(request.ip)) {
    throw new AppError(404, "NOT_FOUND", "Recurso nao encontrado.");
  }
}
