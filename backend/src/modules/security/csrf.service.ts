import { createHmac, timingSafeEqual } from "node:crypto";

import { tokenService } from "./token.service.js";

export class CsrfService {
  generateToken() {
    return tokenService.generateSecureToken();
  }

  hashToken(token: string) {
    return tokenService.hashToken(token);
  }

  // O token fica estavel durante a vida da sessao. Antes, cada POST /auth/csrf
  // rotacionava o hash salvo no banco; duas abas (ou duas mutacoes paralelas)
  // podiam invalidar reciprocamente tokens que tinham acabado de ser emitidos.
  //
  // A chave e o cookie de sessao aleatorio (HttpOnly), portanto o valor nao pode
  // ser calculado por outro site e muda automaticamente quando a sessao muda.
  deriveTokenForSession(sessionToken: string) {
    return createHmac("sha256", sessionToken)
      .update("grand-fantasia-royal:csrf:v1", "utf8")
      .digest("base64url");
  }

  // Comparacao em tempo constante, mesmo padrao ja usado em oauth-state.ts e
  // mission-webhook.service.ts. Os dois lados sao digests hex de tamanho fixo,
  // mas o `===` anterior era o unico ponto do codebase que divergia do padrao.
  verifyToken(token: string | undefined, expectedHash: string | null) {
    if (!token || !expectedHash) {
      return false;
    }

    const actual = Buffer.from(this.hashToken(token), "utf8");
    const expected = Buffer.from(expectedHash, "utf8");

    if (actual.length !== expected.length) {
      return false;
    }

    return timingSafeEqual(actual, expected);
  }
}

export const csrfService = new CsrfService();
