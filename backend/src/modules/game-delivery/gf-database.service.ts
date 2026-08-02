import pg from "pg";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";

const { Pool } = pg;

type CreditApInput = {
  accountName: string;
  apAmount: number;
};

type InsertRewardBoxInput = {
  accountName: string;
  itemId: number;
  itemQuantity: number;
  point: number;
};

export type BattlefieldCareerRow = {
  player_name: string;
  player_class: number;
  join_count: number;
  win_count: number;
  lose_count: number;
  mvp_count: number;
  points: number;
};

export type BattlefieldCareerSnapshotRow = {
  player_name: string;
  player_class: number;
  join_count: number;
  win_count: number;
  lose_count: number;
  mvp_count: number;
};

function isGfDatabaseConfigured() {
  return Boolean(env.GF_DB_HOST && env.GF_DB_USER && env.GF_DB_PASSWORD);
}

export class GfDatabaseService {
  private gamePool: pg.Pool | null = null;
  private accountPool: pg.Pool | null = null;
  private statsPool: pg.Pool | null = null;

  isConfigured() {
    return isGfDatabaseConfigured();
  }

  // Leitura publica do ranking de Hall da Fama (battlefield_career). Somente SELECT,
  // sem dados sensiveis. O LIMIT fixo (50) e parametrizacao protegem contra abuso.
  async getBattlefieldRanking(search: string | null) {
    const result = await this.getStatsPool().query<BattlefieldCareerRow>(
      `
        SELECT
          player_name,
          player_class,
          join_count,
          win_count,
          lose_count,
          mvp_count,
          ((win_count * 2) - (lose_count * 3) + (mvp_count * 1)
           - ((join_count - win_count - lose_count) * 3)) AS points
        FROM battlefield_career
        WHERE ($1::text IS NULL OR player_name ILIKE '%' || $1 || '%')
        ORDER BY points DESC
        LIMIT 50
      `,
      [search]
    );

    return result.rows;
  }

  // Leitura completa (sem LIMIT) do battlefield_career, usada pelo snapshot mensal
  // e pelo calculo do ranking do ciclo. Somente SELECT, sem dados sensiveis.
  async getAllBattlefieldCareer() {
    const result = await this.getStatsPool().query<BattlefieldCareerSnapshotRow>(
      `
        SELECT
          player_name,
          player_class,
          join_count,
          win_count,
          lose_count,
          mvp_count
        FROM battlefield_career
      `
    );

    return result.rows;
  }

  // Personagens ativos de um conjunto de contas do jogo. Usado pela rotina de vitorias
  // de Arena para saber quais linhas de battlefield_career pertencem a cada conta
  // linkada no site (uma conta pode ter varios personagens). Somente SELECT.
  // Filtra deleted_time = 0 para excluir personagens deletados.
  async getCharactersByAccountLogins(logins: string[]) {
    if (logins.length === 0) return [];
    const result = await this.getStatsPool().query<{
      account_name: string;
      given_name: string;
    }>(
      `
        SELECT account_name, given_name
        FROM player_characters
        WHERE deleted_time = 0
          AND account_name = ANY($1::text[])
      `,
      [logins]
    );
    return result.rows;
  }

  async creditAp(input: CreditApInput) {
    if (input.apAmount <= 0) {
      throw new AppError(409, "CONFLICT", "Quantidade de AP invalida.");
    }

    const result = await this.getGamePool().query(
      `
        UPDATE tb_user
        SET pvalues = COALESCE(pvalues, 0) + $1
        WHERE mid = $2
      `,
      [input.apAmount, input.accountName]
    );

    if (result.rowCount !== 1) {
      throw new AppError(409, "CONFLICT", "Conta GF nao encontrada.");
    }
  }

  async insertRewardBox(input: InsertRewardBoxInput) {
    // Sanidade simples: a validacao contra a allowlist dinamica (box_game_item_id de
    // reward_tiers ativos) e feita em game-delivery.service antes de chegar aqui.
    if (input.itemId <= 0 || input.itemQuantity <= 0 || input.point < 0) {
      throw new AppError(409, "CONFLICT", "Entrega de recompensa invalida.");
    }

    await this.getAccountPool().query(
      `
        INSERT INTO item_receivable (account_name, item_id, item_quantity, point)
        VALUES ($1, $2, $3, $4)
      `,
      [input.accountName, input.itemId, input.itemQuantity, input.point]
    );
  }

  private createPool(database: string) {
    if (!isGfDatabaseConfigured()) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Banco GF nao configurado.");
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
    if (!this.gamePool) {
      this.gamePool = this.createPool(env.GF_DB_NAME);
    }

    return this.gamePool;
  }

  private getAccountPool() {
    if (!this.accountPool) {
      this.accountPool = this.createPool(env.GF_ACCOUNT_DB_NAME);
    }

    return this.accountPool;
  }

  private getStatsPool() {
    if (!this.statsPool) {
      this.statsPool = this.createPool(env.GF_STATS_DB_NAME);
    }

    return this.statsPool;
  }
}

export const gfDatabaseService = new GfDatabaseService();
