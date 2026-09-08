import { timingSafeEqual } from "node:crypto";

import { tokenService } from "./token.service.js";

export class CsrfService {
  generateToken() {
    return tokenService.generateSecureToken();
  }

  hashToken(token: string) {
    return tokenService.hashToken(token);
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
