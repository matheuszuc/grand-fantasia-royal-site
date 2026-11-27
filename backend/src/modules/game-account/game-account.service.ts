import { createHash } from "node:crypto";

import pg from "pg";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { closePools } from "../../utils/server-shutdown.js";

const { Pool } = pg;

const integrationUnavailableMessage =
  "Nao foi possivel concluir a integracao com o jogo no momento. Tente novamente em instantes.";

export type GameAccountIdentity = {
  gameLogin: string;
  gameAccountId: string;
};

export type GamePasswordSnapshot = GameAccountIdentity & {
  accountPasswordHash: string | null;
  userPasswordHash: string | null;
  userPwdHash: string | null;
};

function isGfDatabaseConfigured() {
  return Boolean(env.GF_DB_HOST && env.GF_DB_USER && env.GF_DB_PASSWORD);
}

function isPgConnectionError(error: unknown) {
  if (!error || typeof error !== "object") return false;

  const code = (error as { code?: unknown }).code;
  const message = error instanceof Error ? error.message.toLowerCase() : "";

  return (
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "EHOSTUNREACH" ||
    code === "ECONNRESET" ||
    message.includes("timeout") ||
    message.includes("connect")
  );
}

function toGameIntegrationError(error: unknown, context: string) {
  if (error instanceof AppError) return error;

  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
  console.warn("GF database operation failed", {
    context,
    code: typeof code === "string" ? code : undefined,
    category: isPgConnectionError(error) ? "connection" : "database"
  });

  return new AppError(503, "PASSWORD_SYNC_FAILED", integrationUnavailableMessage);
}

export function createGamePasswordHash(password: string) {
  return createHash("md5").update(password, "utf8").digest("hex");
}


export class GameAccountService {
  private gamePool: pg.Pool | null = null;
  private accountPool: pg.Pool | null = null;

  async close() {
    const pools = [this.gamePool, this.accountPool].filter((pool): pool is pg.Pool => pool !== null);
    this.gamePool = null;
    this.accountPool = null;
    await closePools(pools);
  }

  async createAccount(input: { gameLogin: string; passwordHash: string }) {
    const existing = await this.findAccountIdentity(input.gameLogin);
    if (existing) {
      throw new AppError(409, "CONFLICT", "Este login ja existe no jogo.");
    }

    let gameClient: pg.PoolClient | null = null;
    let accountClient: pg.PoolClient | null = null;
    let createdIdentity: GameAccountIdentity | null = null;
    let commitStarted = false;

    try {
      gameClient = await this.getGamePool().connect();
      accountClient = await this.getAccountPool().connect();
      await gameClient.query("BEGIN");
      await accountClient.query("BEGIN");

      const userResult = await gameClient.query<{ mid: string; idnum: number }>(
        `INSERT INTO tb_user (mid, password, pwd, pvalues)
         VALUES ($1, $2, $2, 0)
         RETURNING mid, idnum`,
        [input.gameLogin, input.passwordHash]
      );
      const created = userResult.rows[0];
      if (!created) throw new AppError(503, "PASSWORD_SYNC_FAILED", integrationUnavailableMessage);
      createdIdentity = { gameLogin: created.mid, gameAccountId: String(created.idnum) };

      await accountClient.query(
        `INSERT INTO accounts (id, username, password, realname)
         VALUES ($1, $2, $3, $2)`,
        [created.idnum, input.gameLogin, input.passwordHash]
      );

      commitStarted = true;
      await accountClient.query("COMMIT");
      await gameClient.query("COMMIT");

      return createdIdentity;
    } catch (error) {
      await Promise.allSettled([gameClient?.query("ROLLBACK"), accountClient?.query("ROLLBACK")]);
      if (createdIdentity && commitStarted) {
        await this.deleteCreatedAccount(createdIdentity);
      }
      if (error && typeof error === "object" && "code" in error && error.code === "23505") {
        throw new AppError(409, "CONFLICT", "Este login ja existe no jogo.");
      }
      throw toGameIntegrationError(error, "createAccount");
    } finally {
      gameClient?.release();
      accountClient?.release();
    }
  }

  async deleteCreatedAccount(identity: GameAccountIdentity) {
    await this.getAccountPool().query(
      `DELETE FROM accounts WHERE username = $1 AND id = $2`,
      [identity.gameLogin, identity.gameAccountId]
    );
    await this.getGamePool().query(
      `DELETE FROM tb_user WHERE mid = $1 AND idnum = $2`,
      [identity.gameLogin, identity.gameAccountId]
    );

    if (await this.findAccountIdentity(identity.gameLogin)) {
      throw new AppError(503, "PASSWORD_SYNC_FAILED", integrationUnavailableMessage);
    }
  }

  async getPasswordSnapshot(identity: GameAccountIdentity): Promise<GamePasswordSnapshot> {
    try {
      const [userResult, accountResult] = await Promise.all([
        this.getGamePool().query<{ password: string | null; pwd: string | null; idnum: number }>(
          `SELECT password, pwd, idnum FROM tb_user WHERE mid = $1 LIMIT 1`,
          [identity.gameLogin]
        ),
        this.getAccountPool().query<{ password: string | null; id: number }>(
          `SELECT password, id FROM accounts WHERE username = $1 LIMIT 1`,
          [identity.gameLogin]
        )
      ]);

      const user = userResult.rows[0];
      const account = accountResult.rows[0];
      if (!user || !account) {
        throw new AppError(409, "GAME_ACCOUNT_NOT_FOUND", "A conta vinculada nao foi encontrada no jogo.");
      }

      // mid/username is the real primary key in the game databases; idnum/id is only a
      // secondary check. A stale gameAccountId cached on the site side must not block access
      // to an account that genuinely exists in the game, so we trust the id found by login
      // and reconcile the identity instead of failing the lookup.
      const resolvedGameAccountId = String(user.idnum);
      if (resolvedGameAccountId !== identity.gameAccountId || String(account.id) !== identity.gameAccountId) {
        console.warn("GF gameAccountId mismatch reconciled", {
          gameLogin: identity.gameLogin,
          cachedGameAccountId: identity.gameAccountId,
          gameIdnum: user.idnum,
          accountId: account.id
        });
      }

      return {
        gameLogin: identity.gameLogin,
        gameAccountId: resolvedGameAccountId,
        userPasswordHash: user.password,
        userPwdHash: user.pwd,
        accountPasswordHash: account.password
      };
    } catch (error) {
      throw toGameIntegrationError(error, "getPasswordSnapshot");
    }
  }

  async updatePasswordHash(snapshot: GamePasswordSnapshot, newPasswordHash: string) {
    await this.writePasswordHashes(snapshot, {
      accountPasswordHash: newPasswordHash,
      userPasswordHash: newPasswordHash,
      userPwdHash: newPasswordHash
    });
  }

  async restorePasswordHashes(snapshot: GamePasswordSnapshot, expectedCurrentHash: string) {
    await this.writePasswordHashes(
      {
        ...snapshot,
        accountPasswordHash: expectedCurrentHash,
        userPasswordHash: expectedCurrentHash,
        userPwdHash: expectedCurrentHash
      },
      snapshot
    );
  }

  private async writePasswordHashes(
    expected: GamePasswordSnapshot,
    next: Pick<GamePasswordSnapshot, "accountPasswordHash" | "userPasswordHash" | "userPwdHash">
  ) {
    let gameClient: pg.PoolClient | null = null;
    let accountClient: pg.PoolClient | null = null;
    let commitStarted = false;

    try {
      gameClient = await this.getGamePool().connect();
      accountClient = await this.getAccountPool().connect();
      await gameClient.query("BEGIN");
      await accountClient.query("BEGIN");

      const gameResult = await gameClient.query(
        `UPDATE tb_user
         SET password = $1, pwd = $2
         WHERE mid = $3 AND idnum = $4
           AND password IS NOT DISTINCT FROM $5
           AND pwd IS NOT DISTINCT FROM $6`,
        [
          next.userPasswordHash,
          next.userPwdHash,
          expected.gameLogin,
          expected.gameAccountId,
          expected.userPasswordHash,
          expected.userPwdHash
        ]
      );
      const accountResult = await accountClient.query(
        `UPDATE accounts
         SET password = $1
         WHERE username = $2 AND id = $3
           AND password IS NOT DISTINCT FROM $4`,
        [next.accountPasswordHash, expected.gameLogin, expected.gameAccountId, expected.accountPasswordHash]
      );

      if (gameResult.rowCount !== 1 || accountResult.rowCount !== 1) {
        throw new AppError(409, "PASSWORD_UPDATE_CONFLICT", "Outra alteracao de senha esta em andamento.");
      }

      commitStarted = true;
      await accountClient.query("COMMIT");
      await gameClient.query("COMMIT");
    } catch (error) {
      await Promise.allSettled([gameClient?.query("ROLLBACK"), accountClient?.query("ROLLBACK")]);

      if (commitStarted) {
        await Promise.allSettled([
          this.getGamePool().query(
            `UPDATE tb_user SET password = $1, pwd = $2
             WHERE mid = $3 AND idnum = $4
               AND password IS NOT DISTINCT FROM $5
               AND pwd IS NOT DISTINCT FROM $6`,
            [
              expected.userPasswordHash,
              expected.userPwdHash,
              expected.gameLogin,
              expected.gameAccountId,
              next.userPasswordHash,
              next.userPwdHash
            ]
          ),
          this.getAccountPool().query(
            `UPDATE accounts SET password = $1
             WHERE username = $2 AND id = $3
               AND password IS NOT DISTINCT FROM $4`,
            [
              expected.accountPasswordHash,
              expected.gameLogin,
              expected.gameAccountId,
              next.accountPasswordHash
            ]
          )
        ]);

        const restored = await this.getPasswordSnapshot(expected);
        if (
          restored.userPasswordHash !== expected.userPasswordHash ||
          restored.userPwdHash !== expected.userPwdHash ||
          restored.accountPasswordHash !== expected.accountPasswordHash
        ) {
          throw new AppError(503, "PASSWORD_SYNC_FAILED", "Falha critica na compensacao da senha do jogo.");
        }
      }
      throw toGameIntegrationError(error, "writePasswordHashes");
    } finally {
      gameClient?.release();
      accountClient?.release();
    }
  }

  private async findAccountIdentity(gameLogin: string) {
    const [userResult, accountResult] = await Promise.all([
      this.getGamePool().query<{ idnum: number }>(
        `SELECT idnum FROM tb_user WHERE mid = $1 LIMIT 1`,
        [gameLogin]
      ),
      this.getAccountPool().query<{ id: number }>(
        `SELECT id FROM accounts WHERE username = $1 LIMIT 1`,
        [gameLogin]
      )
    ]);
    return userResult.rows[0] ?? accountResult.rows[0] ?? null;
  }

  private createPool(database: string) {
    if (!isGfDatabaseConfigured()) {
      throw new AppError(503, "PASSWORD_SYNC_FAILED", integrationUnavailableMessage);
    }
    return new Pool({
      host: env.GF_DB_HOST,
      port: env.GF_DB_PORT,
      user: env.GF_DB_USER,
      password: env.GF_DB_PASSWORD,
      database,
      ssl: env.GF_DB_SSL === true ? { rejectUnauthorized: true } : false
    });
  }

  private getGamePool() {
    this.gamePool ??= this.createPool(env.GF_DB_NAME);
    return this.gamePool;
  }

  private getAccountPool() {
    this.accountPool ??= this.createPool(env.GF_ACCOUNT_DB_NAME);
    return this.accountPool;
  }
}

export const gameAccountService = new GameAccountService();
