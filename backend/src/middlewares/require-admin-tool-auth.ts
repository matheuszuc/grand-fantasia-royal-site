import { requireAdminApiKey } from "./require-admin-api-key.js";

// Auth das rotas da ferramenta administrativa externa (Electron). DECISAO: essas rotas
// sao acessadas SOMENTE via API key dedicada — sem fallback de cookie/CSRF/Origin, pois
// nao ha sessao de browser. Este wrapper e o unico ponto de amarracao caso, no futuro,
// se queira reintroduzir um fallback de cookie para uso via painel web.
export function requireAdminToolAuth(requiredScope: string) {
  return requireAdminApiKey(requiredScope);
}
