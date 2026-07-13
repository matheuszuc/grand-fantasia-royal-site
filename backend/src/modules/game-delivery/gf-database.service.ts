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

type AdjustPrestigeInput = {
  playerId: number;
  prestigeId: number;
  amount: number;
};

export type AdjustPrestigeResult = {
  previousExp: number;
  newExp: number;
};

// Maior valor de um int4 no Postgres. exp e integer no gf_gs.prestige; um resultado acima
// disto estouraria a coluna, entao rejeitamos antes de escrever (409, em vez de deixar o
// pg lancar 22003 como erro generico).
const INT4_MAX = 2147483647;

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

// Um personagem da conta (player_characters). id e o player_id usado em inventory1/storage1.
export type AccountCharacterRow = {
  id: number;
  given_name: string;
  class_id: number;
};

// Linha consolidada do inventario de uma conta: quantidade na mochila (inventory1),
// no banco (storage1) e o total, agrupada por item_id.
export type AccountInventoryItemRow = {
  item_id: number;
  backpack: number;
  storage: number;
  total: number;
};

export type AccountInventoryResult = {
  accountName: string;
  characters: AccountCharacterRow[];
  inventory: AccountInventoryItemRow[];
};

// Uma conta que possui o item consultado, com a quantidade na mochila, no banco e o total.
export type ItemHoldingAccountRow = {
  account_name: string;
  backpack: number;
  storage: number;
  total: number;
};

export type ItemHoldingsResult = {
  itemId: number;
  totalQuantity: number;
  accounts: ItemHoldingAccountRow[];
};

// Um personagem no detalhamento do ranking de gold: nick e o gold que ele carrega.
export type GoldRankingCharacterRow = {
  given_name: string;
  gold: number;
};

// Uma conta no ranking de gold: total somado dos personagens + detalhamento individual.
export type GoldRankingAccountRow = {
  account_name: string;
  totalGold: number;
  characters: GoldRankingCharacterRow[];
};

export type GoldRankingResult = {
  totalGold: number;
  accounts: GoldRankingAccountRow[];
};

function isGfDatabaseConfigured() {
  return Boolean(env.GF_DB_HOST && env.GF_DB_USER && env.GF_DB_PASSWORD);
}

export class GfDatabaseService {
  private gamePool: pg.Pool | null = null;
  private accountPool: pg.Pool | null = null;
  private statsPool: pg.Pool | null = null;
  // Cache curto da lista de contas GM (byauthority = 5). Muda raramente; evita uma query
  // extra no gf_ms em toda chamada de ranking. Nomes ja normalizados para minusculas.
  private gmAccountNamesCache: { names: string[]; expiresAt: number } | null = null;
  private readonly GM_ACCOUNT_CACHE_TTL_MS = 5 * 60 * 1000;

  isConfigured() {
    return isGfDatabaseConfigured();
  }

  // Lista de contas a EXCLUIR dos rankings agregados (gold, item-holdings), combinando
  // duas fontes: (1) contas GM marcadas com byauthority = 5 no gf_ms (via getGamePool) e
  // (2) a lista manual STAFF_EXCLUDED_ACCOUNTS (CSV no env), para staff/GM que nao tem a
  // flag tecnica marcada no banco do jogo. Union sem duplicatas, tudo em minusculas para
  // comparacao case-insensitive contra LOWER(account_name) no gf_gs. Cacheado por
  // GM_ACCOUNT_CACHE_TTL_MS (a env so muda em restart, entao o cache longo e seguro).
  async getGmAccountNames(): Promise<string[]> {
    const now = Date.now();

    if (this.gmAccountNamesCache && this.gmAccountNamesCache.expiresAt > now) {
      return this.gmAccountNamesCache.names;
    }

    const result = await this.getGamePool().query<{ mid: string }>(
      `
        SELECT mid
        FROM tb_user
        WHERE byauthority = $1
      `,
      [5]
    );

    const staffFromEnv = env.STAFF_EXCLUDED_ACCOUNTS.split(",")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0);

    const names = Array.from(
      new Set([...result.rows.map((row) => row.mid.toLowerCase()), ...staffFromEnv])
    );

    this.gmAccountNamesCache = {
      names,
      expiresAt: now + this.GM_ACCOUNT_CACHE_TTL_MS
    };

    return names;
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

  // Inventario consolidado de uma CONTA a partir do nick de um personagem. Resolve o
  // account_name via given_name (indice UNICO em player_characters), lista todos os
  // personagens da conta e soma inventory1 (mochila) + storage1 (banco) de todos eles,
  // agrupado por item_id. Somente SELECT. Retorna null se o nick nao existir (404 no
  // controller). durability = quantidade do item. SUM vem como string do pg -> Number.
  async getAccountInventoryByNickname(nickname: string): Promise<AccountInventoryResult | null> {
    const pool = this.getStatsPool();

    const accountResult = await pool.query<{ account_name: string }>(
      `
        SELECT account_name
        FROM player_characters
        WHERE given_name = $1
        LIMIT 1
      `,
      [nickname]
    );

    const accountRow = accountResult.rows[0];

    if (!accountRow) {
      return null;
    }

    const accountName = accountRow.account_name;

    const charactersResult = await pool.query<AccountCharacterRow>(
      `
        SELECT id, given_name, class_id
        FROM player_characters
        WHERE account_name = $1
        ORDER BY id
      `,
      [accountName]
    );

    const playerIds = charactersResult.rows.map((row) => row.id);

    let inventory: AccountInventoryItemRow[] = [];

    if (playerIds.length > 0) {
      const inventoryResult = await pool.query<{
        item_id: number;
        backpack: string;
        storage: string;
      }>(
        `
          SELECT
            item_id,
            SUM(CASE WHEN src = 'inv' THEN qty ELSE 0 END) AS backpack,
            SUM(CASE WHEN src = 'sto' THEN qty ELSE 0 END) AS storage
          FROM (
            SELECT item_id, durability AS qty, 'inv' AS src
            FROM inventory1
            WHERE player_id = ANY($1::int[])
            UNION ALL
            SELECT item_id, durability AS qty, 'sto' AS src
            FROM storage1
            WHERE player_id = ANY($1::int[])
          ) t
          GROUP BY item_id
          ORDER BY item_id
        `,
        [playerIds]
      );

      inventory = inventoryResult.rows.map((row) => {
        const backpack = Number(row.backpack);
        const storage = Number(row.storage);

        return {
          item_id: row.item_id,
          backpack,
          storage,
          total: backpack + storage
        };
      });
    }

    return {
      accountName,
      characters: charactersResult.rows,
      inventory
    };
  }

  // Busca por item_id: soma inventory1 (mochila) + storage1 (banco) do item, agrupada
  // por CONTA (account_name, via join em player_characters). Retorna o total global do
  // item existente no jogo e o top 50 de contas por total. Somente SELECT. item_id NAO
  // tem indice — full scan aceitavel no volume atual (inventory1 ~40k, storage1 ~6k).
  async getItemHoldings(itemId: number): Promise<ItemHoldingsResult> {
    const pool = this.getStatsPool();
    // Contas GM (minusculas) excluidas do agregado e do total (contas de teste/staff).
    const gmAccountNames = await this.getGmAccountNames();

    const accountsResult = await pool.query<{
      account_name: string;
      backpack: string;
      storage: string;
    }>(
      `
        SELECT
          pc.account_name,
          SUM(CASE WHEN t.src = 'inv' THEN t.qty ELSE 0 END) AS backpack,
          SUM(CASE WHEN t.src = 'sto' THEN t.qty ELSE 0 END) AS storage
        FROM (
          SELECT player_id, durability AS qty, 'inv' AS src
          FROM inventory1
          WHERE item_id = $1
          UNION ALL
          SELECT player_id, durability AS qty, 'sto' AS src
          FROM storage1
          WHERE item_id = $1
        ) t
        JOIN player_characters pc ON pc.id = t.player_id
        WHERE LOWER(pc.account_name) <> ALL($2::text[])
        GROUP BY pc.account_name
        ORDER BY SUM(t.qty) DESC
        LIMIT 50
      `,
      [itemId, gmAccountNames]
    );

    const totalResult = await pool.query<{ total: string | null }>(
      `
        SELECT COALESCE(SUM(t.qty), 0) AS total
        FROM (
          SELECT player_id, durability AS qty FROM inventory1 WHERE item_id = $1
          UNION ALL
          SELECT player_id, durability AS qty FROM storage1 WHERE item_id = $1
        ) t
        JOIN player_characters pc ON pc.id = t.player_id
        WHERE LOWER(pc.account_name) <> ALL($2::text[])
      `,
      [itemId, gmAccountNames]
    );

    const accounts = accountsResult.rows.map((row) => {
      const backpack = Number(row.backpack);
      const storage = Number(row.storage);

      return {
        account_name: row.account_name,
        backpack,
        storage,
        total: backpack + storage
      };
    });

    return {
      itemId,
      totalQuantity: Number(totalResult.rows[0]?.total ?? 0),
      accounts
    };
  }

  // Ranking de gold do jogo: soma player_characters.gold agrupado por account_name
  // (indice em account_name), top 50 contas por total. Cada conta traz o detalhamento
  // por personagem (nick + gold) via json_agg. Retorna tambem o total global de gold
  // existente no jogo. Somente SELECT. gold e bigint; SUM vem como string do pg (o total
  // global pode estourar Number.MAX_SAFE_INTEGER num servidor com muita economia, mas o
  // gold por personagem/conta cabe com folga) -> convertido com Number no mapeamento.
  async getGoldRanking(): Promise<GoldRankingResult> {
    const pool = this.getStatsPool();
    // Contas GM (minusculas) excluidas do ranking e do total (contas de teste/staff).
    const gmAccountNames = await this.getGmAccountNames();

    const accountsResult = await pool.query<{
      account_name: string;
      total_gold: string;
      characters: GoldRankingCharacterRow[];
    }>(
      `
        SELECT
          account_name,
          SUM(gold) AS total_gold,
          json_agg(
            json_build_object('given_name', given_name, 'gold', gold)
            ORDER BY gold DESC
          ) AS characters
        FROM player_characters
        WHERE LOWER(account_name) <> ALL($1::text[])
        GROUP BY account_name
        ORDER BY SUM(gold) DESC
        LIMIT 50
      `,
      [gmAccountNames]
    );

    const totalResult = await pool.query<{ total: string | null }>(
      `
        SELECT COALESCE(SUM(gold), 0) AS total
        FROM player_characters
        WHERE LOWER(account_name) <> ALL($1::text[])
      `,
      [gmAccountNames]
    );

    const accounts = accountsResult.rows.map((row) => ({
      account_name: row.account_name,
      totalGold: Number(row.total_gold),
      characters: row.characters.map((character) => ({
        given_name: character.given_name,
        gold: Number(character.gold)
      }))
    }));

    return {
      totalGold: Number(totalResult.rows[0]?.total ?? 0),
      accounts
    };
  }

  // Verifica se uma conta existe no gf_ms (tb_user.mid). Usado pelas acoes administrativas
  // manuais para devolver 404 ANTES de escrever (credit-ap/send-item). Somente SELECT.
  async accountExists(accountName: string): Promise<boolean> {
    const result = await this.getGamePool().query(
      `
        SELECT 1
        FROM tb_user
        WHERE mid = $1
        LIMIT 1
      `,
      [accountName]
    );

    return (result.rowCount ?? 0) > 0;
  }

  // Le a existencia e o nivel de autoridade (byauthority) de uma conta no gf_ms (tb_user).
  // Usado pela moderacao (ban/unban) para devolver 404 quando a conta nao existe e para
  // checar se e uma conta GM (byauthority = 5) antes de banir, alem de expor o estado
  // anterior na resposta. Somente SELECT. byauthority ausente vira null (exists=true).
  async getAccountAuthority(
    mid: string
  ): Promise<{ exists: boolean; byauthority: number | null }> {
    const result = await this.getGamePool().query<{ mid: string; byauthority: number | null }>(
      `
        SELECT mid, byauthority
        FROM tb_user
        WHERE mid = $1
        LIMIT 1
      `,
      [mid]
    );

    const row = result.rows[0];

    if (!row) {
      return { exists: false, byauthority: null };
    }

    return { exists: true, byauthority: row.byauthority };
  }

  // Escreve o byauthority de uma conta no gf_ms (tb_user). Usado pela moderacao para banir
  // (255) ou desbanir (0). A existencia da conta e as protecoes (ex.: nao banir GM) sao
  // verificadas antes, no controller, via getAccountAuthority. rowCount != 1 => 409.
  async setAccountAuthority(mid: string, value: number): Promise<void> {
    const result = await this.getGamePool().query(
      `
        UPDATE tb_user
        SET byauthority = $2
        WHERE mid = $1
      `,
      [mid, value]
    );

    if (result.rowCount !== 1) {
      throw new AppError(409, "CONFLICT", "Conta GF nao encontrada.");
    }
  }

  // Troca a senha de uma conta no gf_ms (tb_user), gravando o MESMO hash MD5 em password e
  // pwd (os dois campos que o jogo usa; pvalues NAO e senha e nao e tocado). O hash e
  // calculado no controller — este metodo so persiste, nunca ve a senha em texto puro. A
  // existencia da conta e verificada antes, no controller, via accountExists; rowCount != 1
  // aqui significa que a conta sumiu entre a checagem e o UPDATE (=> 409). Escrita direta,
  // sem fila. Obs.: a mudanca so vale para novos logins (senha lida no login do jogo).
  async changeAccountPassword(mid: string, passwordHash: string): Promise<void> {
    const result = await this.getGamePool().query(
      `
        UPDATE tb_user
        SET password = $2,
            pwd = $2
        WHERE mid = $1
      `,
      [mid, passwordHash]
    );

    if (result.rowCount !== 1) {
      throw new AppError(409, "CONFLICT", "Conta GF nao encontrada.");
    }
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

  // Resolve o player_id (player_characters.id) a partir do nome do PERSONAGEM (given_name,
  // indice UNICO). Diferente das acoes por conta (accountExists via gf_ms), prestige e por
  // personagem. Somente SELECT no gf_gs. Retorna null se o nick nao existir (404 no controller).
  async resolvePlayerIdByCharacterName(characterName: string): Promise<number | null> {
    const result = await this.getStatsPool().query<{ id: number }>(
      `
        SELECT id
        FROM player_characters
        WHERE given_name = $1
        LIMIT 1
      `,
      [characterName]
    );

    return result.rows[0]?.id ?? null;
  }

  // Soma amount ao exp de um (player_id, prestige_id) em gf_gs.prestige, com piso em 0. Tudo
  // numa transacao com FOR UPDATE para ler o valor anterior e gravar o novo de forma atomica
  // e serializada (sem race entre requisicoes concorrentes). Para garantir que a linha exista
  // e possa ser travada (FOR UPDATE nao trava linha inexistente), primeiro um INSERT ... ON
  // CONFLICT DO NOTHING semeia a linha (level=1, exp=0) quando ausente — o previousExp lido em
  // seguida e 0 nesse caso, coerente com "criar do zero". O level nunca e alterado num ajuste
  // de exp existente. PK (player_id, prestige_id) sustenta o ON CONFLICT.
  async adjustPrestige(input: AdjustPrestigeInput): Promise<AdjustPrestigeResult> {
    const pool = this.getStatsPool();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // Garante a existencia da linha para poder trava-la; se ja existir, nao mexe em nada.
      await client.query(
        `
          INSERT INTO prestige (player_id, prestige_id, level, exp)
          VALUES ($1, $2, 1, 0)
          ON CONFLICT (player_id, prestige_id) DO NOTHING
        `,
        [input.playerId, input.prestigeId]
      );

      const current = await client.query<{ exp: number }>(
        `
          SELECT exp
          FROM prestige
          WHERE player_id = $1 AND prestige_id = $2
          FOR UPDATE
        `,
        [input.playerId, input.prestigeId]
      );

      const previousExp = current.rows[0]?.exp ?? 0;
      const newExp = Math.max(previousExp + input.amount, 0);

      if (newExp > INT4_MAX) {
        throw new AppError(409, "CONFLICT", "Resultado de prestige excede o limite do jogo.");
      }

      await client.query(
        `
          UPDATE prestige
          SET exp = $3
          WHERE player_id = $1 AND prestige_id = $2
        `,
        [input.playerId, input.prestigeId, newExp]
      );

      await client.query("COMMIT");

      return { previousExp, newExp };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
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
