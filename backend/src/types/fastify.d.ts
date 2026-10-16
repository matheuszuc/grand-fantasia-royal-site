import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    adminUserId?: string;
    // Ator administrativo autenticado por API key dedicada (ferramenta externa).
    // Preenchido por require-admin-api-key; ausente em requisicoes normais de cookie.
    adminActor?: {
      userId: string;
      via: "api_key";
      apiKeyId: string;
      // Scope que autorizou a rota atual; scopes = lista completa da key.
      scope: string;
      scopes: string[];
    };
  }
}
