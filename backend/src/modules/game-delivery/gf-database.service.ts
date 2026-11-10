import pg from "pg";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { closePools } from "../../utils/server-shutdown.js";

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
  player_id: number;
  player_name: string;
  player_class: number;
  join_count: number;
  win_count: number;
  lose_count: number;
  mvp_count: number;
};

export type ActiveRankingCharacterRow = {
  character_id: number;
  player_name: string;
  player_class: number;
  join_count: number;
  win_count: number;
  lose_count: number;
  mvp_count: number;
  // true quando existe linha de arena mas o nome dela difere do given_name atual
  // (personagem renomeado). Esses nunca casavam no antigo join por nome.
  arena_name_mismatch?: boolean;
};

export type GameCharacterProfileRow = {
  id: number;
  name: string;
  level: number | null;
  classId: number | null;
};

export type GameCharacterIdRow = {
  id: number;
  account_name: string;
  given_name: string;
};

// Uma linha de retorno de public.mission_get. "value" e o nibble de 3 bits
// extraido de state_raw para o slot da missao; "result" e a traducao textual
// feita pela propria funcao.
export type MissionStateRow = {
  shard: string;
  pid: number;
  mission_id: number;
  idx: number;
  slot: number;
  state_raw: number;
  value: number;
  result: string;
};

export type CharacterActivityRow = {
  accountName: string;
  characterName: string | null;
  totalXp: bigint;
  totalGold: bigint;
};

export type BattlefieldRecordRow = {
  category: string;
  character_id: number;
  player_name: string;
  player_class: number;
  value: string | number;
};

// player_characters.privilege a partir do qual o personagem e GM. Personagens de GM
// ficam fora dos recordes (valores de teste/eventos distorcem o Hall da Fama);
// niveis abaixo (ex.: 1, equipe [GS]) continuam contando.
export const GM_PRIVILEGE_MIN = 5;

// Um detentor por categoria: maior valor numa unica partida (colunas hight_* de
// battlefield_career), so personagens nao deletados e nao GM, join por id (nunca por nome).
// Valor 0/nulo nao conta como recorde. Empate: menor player_id. Contas da equipe
// abaixo de GM entram normalmente. Nao usa battlefield_month nem depende do reset da arena.
export const BATTLEFIELD_RECORDS_SQL = `
  WITH career AS (
    SELECT pc.id AS character_id, pc.given_name AS player_name, COALESCE(bc.player_class, 0) AS player_class,
      bc.hight_kill, bc.hight_damage, bc.hight_altar_damage, bc.hight_cure, bc.hight_score
    FROM battlefield_career bc
    JOIN player_characters pc ON pc.id = bc.player_id
    WHERE pc.deleted_time = 0 AND pc.privilege < ${GM_PRIVILEGE_MIN}
  )
  ${(["kill", "damage", "altar_damage", "cure", "score"] as const).map((column) => `(
    SELECT '${column}' AS category, character_id, player_name, player_class, hight_${column} AS value
    FROM career WHERE hight_${column} > 0
    ORDER BY hight_${column} DESC, character_id ASC LIMIT 1
  )`).join(" UNION ALL ")}
`;

function isGfDatabaseConfigured() {
  return Boolean(env.GF_DB_HOST && env.GF_DB_USER && env.GF_DB_PASSWORD);
}

export class GfDatabaseService {
  private gamePool: pg.Pool | null = null;
  private accountPool: pg.Pool | null = null;
  private statsPool: pg.Pool | null = null;

  async close() {
    const pools = [this.gamePool, this.accountPool, this.statsPool].filter((pool): pool is pg.Pool => pool !== null);
    this.gamePool = null;
    this.accountPool = null;
    this.statsPool = null;
    await closePools(pools);
  }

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
          player_id,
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

  // Fonte primaria do Ranking Royal: todo personagem ativo do jogo. battlefield_career
  // e opcional porque o personagem pode nunca ter entrado na arena. O join fica no
  // proprio gf_gs; o baseline mora no banco do site e e combinado no servico de ranking.
  // O join e SEMPRE por id (bc.player_id = pc.id): battlefield_career.player_name fica
  // desatualizado quando o personagem e renomeado ou deletado, e nomes se repetem.
  // given_name serve apenas para exibicao e busca.
  async getActiveRankingCharacters(search: string | null, limit: number | null = null) {
    const result = await this.getStatsPool().query<ActiveRankingCharacterRow>(
      `
        SELECT
          pc.id AS character_id,
          pc.given_name AS player_name,
          COALESCE(bc.player_class, 0) AS player_class,
          COALESCE(bc.join_count, 0) AS join_count,
          COALESCE(bc.win_count, 0) AS win_count,
          COALESCE(bc.lose_count, 0) AS lose_count,
          COALESCE(bc.mvp_count, 0) AS mvp_count,
          (bc.player_id IS NOT NULL AND bc.player_name IS DISTINCT FROM pc.given_name) AS arena_name_mismatch
        FROM player_characters pc
        LEFT JOIN battlefield_career bc ON bc.player_id = pc.id
        WHERE pc.deleted_time = 0
          AND ($1::text IS NULL OR pc.given_name ILIKE '%' || $1 || '%')
        ORDER BY COALESCE(bc.win_count, 0) DESC, pc.id ASC
        LIMIT $2
      `,
      [search, limit]
    );

    return result.rows;
  }

  // Recordes de todos os tempos (Hall da Fama). Somente SELECT; ver BATTLEFIELD_RECORDS_SQL.
  async getBattlefieldRecords() {
    const result = await this.getStatsPool().query<BattlefieldRecordRow>(BATTLEFIELD_RECORDS_SQL);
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

  // Personagens ativos das contas do jogo vinculadas a um usuario do site, para o
  // painel do jogador. Somente SELECT; deletados (deleted_time <> 0) ficam de fora.
  async getCharacterProfilesByAccountLogins(logins: string[]): Promise<GameCharacterProfileRow[]> {
    if (logins.length === 0) return [];
    const result = await this.getStatsPool().query<{ id: number; given_name: string; level: number | null; class_id: number | null }>(
      `
        SELECT id, given_name, level, class_id
        FROM player_characters
        WHERE deleted_time = 0
          AND account_name = ANY($1::text[])
        ORDER BY level DESC NULLS LAST, id ASC
        LIMIT 30
      `,
      [logins]
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      name: row.given_name,
      level: row.level === null ? null : Number(row.level),
      classId: row.class_id === null ? null : Number(row.class_id)
    }));
  }

  // Conta do jogo (account_name) de cada personagem, para o Hall da Fama mostrar o
  // avatar escolhido pelo dono no site. Somente SELECT.
  async getAccountNamesByCharacterIds(ids: number[]): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const result = await this.getStatsPool().query<{ id: number; account_name: string }>(
      "SELECT id, account_name FROM player_characters WHERE deleted_time = 0 AND id = ANY($1::int4[])",
      [ids]
    );
    return new Map(result.rows.map((row) => [Number(row.id), row.account_name]));
  }

  // Personagens ativos com o id numerico (player_id) usado pelas tabelas de estado
  // de missao do jogo (final_mission_state1/2, lidas via public.mission_get). O
  // cron de missoes do Passe precisa do id, nao so do nome. Somente SELECT.
  async getCharacterIdsByAccountLogins(logins: string[]): Promise<GameCharacterIdRow[]> {
    if (logins.length === 0) return [];
    const result = await this.getStatsPool().query<GameCharacterIdRow>(
      `
        SELECT id, account_name, given_name
        FROM player_characters
        WHERE deleted_time = 0
          AND account_name = ANY($1::text[])
      `,
      [logins]
    );
    return result.rows;
  }

  // Estado de UMA missao para UM personagem, via a funcao SQL somente-leitura
  // public.mission_get (STABLE) mantida pela equipe do jogo. Esta chamada e
  // ESTRITAMENTE de leitura: existe uma variante da funcao com um parametro
  // do_delete capaz de apagar/resetar o estado da missao, e ela NUNCA deve ser
  // usada aqui — o site so observa o progresso, jamais o altera. Por isso a
  // chamada e sempre posicional com exatamente dois argumentos (player_id,
  // mission_id): se a funcao instalada no banco tiver um terceiro parametro de
  // delecao com default, ele permanece no default (false) e nunca e ativado.
  //
  // A funcao retorna SETOF record (uma linha por shard onde o jogador existe;
  // normalmente zero ou uma). Devolvemos todas as linhas e deixamos o servico
  // decidir como consolidar.
  async getMissionState(playerId: number, missionId: number): Promise<MissionStateRow[]> {
    const result = await this.getStatsPool().query<MissionStateRow>(
      `SELECT shard, pid, mission_id, idx, slot, state_raw, value, result
         FROM public.mission_get($1::int4, $2::int4)`,
      [playerId, missionId]
    );
    return result.rows;
  }

  // Snapshot agregado por conta para o rastreamento de atividade dos convites.
  // Soma todos os personagens ativos: trocar de personagem nao perde progresso e
  // qualquer aumento real de XP/Gold na conta conta como atividade.
  async getCharacterActivityByAccountLogins(logins: string[]): Promise<CharacterActivityRow[]> {
    if (logins.length === 0) return [];
    const result = await this.getStatsPool().query<{
      account_name: string;
      character_name: string | null;
      total_xp: string;
      total_gold: string;
    }>(
      `
        SELECT
          account_name,
          (array_agg(given_name ORDER BY exp DESC, id ASC))[1] AS character_name,
          COALESCE(SUM(exp), 0)::text AS total_xp,
          COALESCE(SUM(gold), 0)::text AS total_gold
        FROM player_characters
        WHERE deleted_time = 0
          AND account_name = ANY($1::text[])
        GROUP BY account_name
      `,
      [logins]
    );
    return result.rows.map((row) => ({
      accountName: row.account_name,
      characterName: row.character_name,
      totalXp: BigInt(row.total_xp),
      totalGold: BigInt(row.total_gold)
    }));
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

  // Only manual external purchases use this path. The row lock keeps the two
  // balance snapshots tied to the same GF write even with concurrent credits.
  async creditApWithBalanceSnapshot(input: CreditApInput) {
    if (!Number.isSafeInteger(input.apAmount) || input.apAmount <= 0) {
      throw new AppError(409, "CONFLICT", "Quantidade de AP invalida.");
    }
    const client = await this.getGamePool().connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      const before = await client.query<{ pvalues: number | null }>(
        "SELECT pvalues FROM tb_user WHERE mid = $1 FOR UPDATE", [input.accountName]
      );
      if (before.rowCount !== 1) throw new AppError(409, "CONFLICT", "Conta GF nao encontrada.");
      const rcBefore = before.rows[0]?.pvalues ?? 0;
      if (!Number.isSafeInteger(rcBefore) || !Number.isSafeInteger(rcBefore + input.apAmount)) {
        throw new AppError(409, "CONFLICT", "Saldo GF invalido.");
      }
      const after = await client.query<{ pvalues: number }>(
        "UPDATE tb_user SET pvalues = $1 WHERE mid = $2 RETURNING pvalues",
        [rcBefore + input.apAmount, input.accountName]
      );
      const rcAfter = after.rows[0]?.pvalues;
      if (after.rowCount !== 1 || rcAfter !== rcBefore + input.apAmount) {
        throw new AppError(409, "CONFLICT", "Saldo GF inconsistente.");
      }
      await client.query("COMMIT");
      committed = true;
      return { rcBefore, rcAdded: input.apAmount, rcAfter };
    } catch (error) {
      if (!committed) {
        try { await client.query("ROLLBACK"); } catch { /* outcome remains unknown to caller */ }
      }
      throw error;
    } finally {
      client.release();
    }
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
