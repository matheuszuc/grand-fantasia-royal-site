import argon2 from "argon2";

// Hash Argon2id pre-computado de uma senha aleatoria que nunca e aceita. Ele
// mantem o mesmo custo de verificacao quando o e-mail informado nao existe.
export const DUMMY_LOGIN_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$V7ca1c6WvVfgzL35ErrO/Q$Tcr/NYP72YFtf5Li4ZJnS0vnaVOvXKleVM9+4q/rEhY";

export class PasswordService {
  hashPassword(password: string) {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1
    });
  }

  verifyPassword(passwordHash: string, password: string) {
    return argon2.verify(passwordHash, password);
  }

  verifyLoginPassword(passwordHash: string | null | undefined, password: string) {
    return this.verifyPassword(passwordHash ?? DUMMY_LOGIN_PASSWORD_HASH, password);
  }
}

export const passwordService = new PasswordService();
