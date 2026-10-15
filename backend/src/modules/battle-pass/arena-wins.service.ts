import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { battlePassService } from "./battle-pass.service.js";
import { ARENA_WIN_BLOCK_XP, getSaoPauloYearMonth } from "./battle-pass.logic.js";

// Sumario da execucao de uma checagem de vitorias de Arena. Retornado principalmente
// para observabilidade em testes/cron logs — a rotina em si nao lanca em cenarios
// esperados (usuario sem conta linkada, GF fora do ar, etc).
// Reancoragem unica apos o join com battlefield_career passar de nome para id.
export const ARENA_WINS_ID_JOIN_REANCHOR_KEY = "arena-wins-battlefield-id-join-reanchor";

export type ArenaWinsCheckSummary = {
  usersChecked: number;
  usersWithoutCharacters: number;
  usersWithReset: number;
  blocksGranted: number;
  baselinesCreated: number;
  errors: number;
};

// Pontos "puros" da rotina. Testaveis com clients/mocks. O cron so plumba isto
// para a rotina scheduladora.
export class ArenaWinsService {
  // Executa uma checagem completa: para cada usuario com conta do jogo linkada,
  // garante que existe baseline do mes corrente, calcula quantos blocos de N vitorias
  // ele merece e concede o que faltar via grantBattlePassXp (source ARENA_WIN,
  // dedup natural via BattlePassXpEvent unique).
  async runCheck(now = new Date()): Promise<ArenaWinsCheckSummary> {
    const summary: ArenaWinsCheckSummary = {
      usersChecked: 0,
      usersWithoutCharacters: 0,
      usersWithReset: 0,
      blocksGranted: 0,
      baselinesCreated: 0,
      errors: 0
    };

    if (!gfDatabaseService.isConfigured()) {
      console.warn("arena wins cron skipped: gf database not configured");
      return summary;
    }

    const { year, month } = getSaoPauloYearMonth(now);
    const winsPerBlock = env.BATTLE_PASS_ARENA_WINS_PER_BLOCK;
    if (winsPerBlock <= 0) return summary;

    // "Usuarios relevantes" = qualquer um com pelo menos uma GameAccount linkada.
    // Nao iteramos battlefield_career inteiro (pode ser grande e a maioria nao tem
    // conta no site). Buscamos so o subconjunto que importa.
    const linkedAccounts = await prisma.gameAccount.findMany({
      where: { status: "linked" },
      select: { userId: true, gameLogin: true }
    });

    if (linkedAccounts.length === 0) return summary;

    // Agrupa logins por usuario (um usuario pode ter varias contas linkadas).
    const loginsByUser = new Map<string, string[]>();
    for (const account of linkedAccounts) {
      const list = loginsByUser.get(account.userId) ?? [];
      list.push(account.gameLogin);
      loginsByUser.set(account.userId, list);
    }

    const allLogins = linkedAccounts.map((account) => account.gameLogin);
    const characters = await gfDatabaseService.getCharacterIdsByAccountLogins(allLogins);

    // login -> [player_id...]. Nunca por nome: battlefield_career.player_name fica
    // desatualizado em renomeacoes/delecoes e nomes podem se repetir.
    const charactersByLogin = new Map<string, number[]>();
    for (const character of characters) {
      const list = charactersByLogin.get(character.account_name) ?? [];
      list.push(Number(character.id));
      charactersByLogin.set(character.account_name, list);
    }

    // Snapshot completo de battlefield_career para lookup por id do personagem.
    const careerRows = await gfDatabaseService.getAllBattlefieldCareer();
    const winCountByCharacter = new Map<number, number>();
    const careerNameByCharacter = new Map<number, string>();
    for (const row of careerRows) {
      winCountByCharacter.set(Number(row.player_id), row.win_count);
      careerNameByCharacter.set(Number(row.player_id), row.player_name);
    }

    await this.reanchorRenamedCharacters({
      year, month, loginsByUser, characters, winCountByCharacter, careerNameByCharacter
    });

    for (const [userId, logins] of loginsByUser.entries()) {
      summary.usersChecked += 1;

      // Todos os personagens ativos das contas linkadas deste usuario.
      const userCharacters = logins.flatMap((login) => charactersByLogin.get(login) ?? []);
      if (userCharacters.length === 0) {
        summary.usersWithoutCharacters += 1;
        continue;
      }

      // win_count total do usuario = soma de todos os seus personagens.
      let currentTotalWins = 0;
      for (const characterId of userCharacters) {
        currentTotalWins += winCountByCharacter.get(characterId) ?? 0;
      }

      try {
        const outcome = await this.reconcileUser({
          userId,
          year,
          month,
          currentTotalWins,
          winsPerBlock
        });
        summary.blocksGranted += outcome.blocksGrantedNow;
        if (outcome.baselineCreated) summary.baselinesCreated += 1;
        if (outcome.detectedReset) summary.usersWithReset += 1;
      } catch (error) {
        summary.errors += 1;
        console.error("arena wins cron: user reconciliation failed", { userId, error });
      }
    }

    return summary;
  }

  // Personagens renomeados (nome em battlefield_career != given_name) nunca casavam no
  // antigo lookup por nome, entao o baseline do mes nao inclui as vitorias deles. Ao
  // somar por id, essas vitorias apareceriam como novas e gerariam blocos retroativos.
  // Uma unica vez, soma essas vitorias ao baseline do mes corrente (sem conceder
  // nada). Baselines criados depois ja nascem com a soma por id. O marcador e criado
  // na mesma transacao, entao rodar de novo nao altera nada.
  private async reanchorRenamedCharacters(input: {
    year: number;
    month: number;
    loginsByUser: Map<string, string[]>;
    characters: Array<{ id: number; account_name: string; given_name: string }>;
    winCountByCharacter: Map<number, number>;
    careerNameByCharacter: Map<number, string>;
  }) {
    if (await prisma.dataMigrationMarker.findUnique({ where: { key: ARENA_WINS_ID_JOIN_REANCHOR_KEY } })) return;
    const renamedByLogin = new Map<string, Array<{ characterId: number; playerName: string; wins: number }>>();
    for (const character of input.characters) {
      const characterId = Number(character.id);
      const careerName = input.careerNameByCharacter.get(characterId);
      const wins = input.winCountByCharacter.get(characterId) ?? 0;
      if (careerName === undefined || careerName === character.given_name || wins <= 0) continue;
      const list = renamedByLogin.get(character.account_name) ?? [];
      list.push({ characterId, playerName: character.given_name, wins });
      renamedByLogin.set(character.account_name, list);
    }
    const details: Array<{ userId: string; addedWins: number; characters: Array<{ characterId: number; playerName: string; wins: number }> }> = [];
    await prisma.$transaction(async (tx) => {
      for (const [userId, logins] of input.loginsByUser.entries()) {
        const renamed = logins.flatMap((login) => renamedByLogin.get(login) ?? []);
        if (renamed.length === 0) continue;
        const baseline = await tx.arenaWinBaseline.findUnique({
          where: { userId_year_month: { userId, year: input.year, month: input.month } }
        });
        if (!baseline) continue;
        const addedWins = renamed.reduce((sum, entry) => sum + entry.wins, 0);
        await tx.arenaWinBaseline.update({
          where: { id: baseline.id },
          data: { baselineWinCount: baseline.baselineWinCount + addedWins }
        });
        details.push({ userId, addedWins, characters: renamed });
      }
      await tx.dataMigrationMarker.create({ data: { key: ARENA_WINS_ID_JOIN_REANCHOR_KEY, details } });
    });
    console.warn("arena wins cron: reancoragem unica de personagens renomeados (join por id)", { year: input.year, month: input.month, reanchored: details });
  }

  // Reconcilia um usuario: cria baseline se nao existir, calcula blocos esperados
  // e concede os que faltam. Retorna sumario para logging.
  private async reconcileUser(input: {
    userId: string;
    year: number;
    month: number;
    currentTotalWins: number;
    winsPerBlock: number;
  }) {
    const baseline = await prisma.arenaWinBaseline.upsert({
      where: {
        userId_year_month: {
          userId: input.userId,
          year: input.year,
          month: input.month
        }
      },
      update: {},
      create: {
        userId: input.userId,
        year: input.year,
        month: input.month,
        baselineWinCount: input.currentTotalWins,
        blocksGranted: 0,
        lastCheckedWinCount: input.currentTotalWins
      }
    });

    // A upsert "update: {}" nao ajuda a saber se acabamos de criar. Comparamos os
    // timestamps: created_at igual a updated_at (com tolerancia de 1s) implica criacao.
    const baselineCreated =
      Math.abs(baseline.updatedAt.getTime() - baseline.createdAt.getTime()) < 1000 &&
      baseline.blocksGranted === 0;

    // Detecta reset administrativo no jogo: win_count atual < baseline. Tratamos
    // como "0 vitorias novas neste mes" e logamos — nao rebaixamos o baseline
    // automaticamente (poderia mascarar bugs).
    let detectedReset = false;
    let newWins = input.currentTotalWins - baseline.baselineWinCount;
    if (newWins < 0) {
      detectedReset = true;
      newWins = 0;
      console.warn("arena wins cron: win_count decreased below baseline", {
        userId: input.userId,
        year: input.year,
        month: input.month,
        baselineWinCount: baseline.baselineWinCount,
        currentTotalWins: input.currentTotalWins
      });
    }

    const expectedBlocks = Math.floor(newWins / input.winsPerBlock);
    const missingBlocks = expectedBlocks - baseline.blocksGranted;

    if (missingBlocks <= 0) {
      if (baseline.lastCheckedWinCount !== input.currentTotalWins) {
        await prisma.arenaWinBaseline.update({
          where: { id: baseline.id },
          data: { lastCheckedWinCount: input.currentTotalWins }
        });
      }
      return { blocksGrantedNow: 0, baselineCreated, detectedReset };
    }

    // Concede cada bloco como um evento distinto para manter dedup natural via
    // BattlePassXpEvent unique (source ARENA_WIN, sourceReference contem o indice
    // do bloco). Se o cron rodar duas vezes rapido, a segunda tentativa vira duplicate.
    let actuallyGranted = 0;
    for (let blockIndex = baseline.blocksGranted + 1; blockIndex <= expectedBlocks; blockIndex += 1) {
      const sourceReference = `arena:${input.year}-${String(input.month).padStart(2, "0")}:block-${blockIndex}`;
      try {
        const result = await battlePassService.grantBattlePassXp({
          userId: input.userId,
          source: "ARENA_WIN",
          sourceReference,
          xpAmount: ARENA_WIN_BLOCK_XP,
          silentIfBlocked: true
        });
        if (result.grantedXp > 0 || result.duplicate) {
          actuallyGranted += 1;
        }
      } catch (error) {
        // silentIfBlocked ja engole AppError; qualquer outro erro para de conceder
        // agora e sera retentado no proximo tick do cron.
        console.error("arena wins cron: grant failed", { userId: input.userId, blockIndex, error });
        break;
      }
    }

    // Concorrencia otimista: a escrita so vale se blocksGranted ainda for o valor
    // que lemos no inicio. Todo o reconcileUser e um read-modify-write nao atomico
    // (upsert -> calcula missingBlocks -> concede -> grava), entao duas execucoes
    // sobrepostas do cron (restart, disparo manual) partiriam do mesmo baseline.
    // XP duplicado ja era impossivel pelo unique de BattlePassXpEvent, mas
    // blocksGranted e os contadores do sumario podiam divergir. Guardar a
    // condicao no proprio WHERE evita isso sem segurar lock durante as concessoes
    // (que abrem transacoes proprias em grantBattlePassXp).
    const applied = await prisma.arenaWinBaseline.updateMany({
      where: { id: baseline.id, blocksGranted: baseline.blocksGranted },
      data: {
        blocksGranted: baseline.blocksGranted + actuallyGranted,
        lastCheckedWinCount: input.currentTotalWins
      }
    });

    if (applied.count === 0) {
      // Outra execucao avancou o baseline no meio do caminho. Os blocos ja foram
      // deduplicados pelo unique; nao sobrescrevemos o valor mais recente.
      console.warn("arena wins cron: baseline changed concurrently, skipping bookkeeping write", {
        userId: input.userId,
        year: input.year,
        month: input.month
      });
      return { blocksGrantedNow: 0, baselineCreated, detectedReset };
    }

    return { blocksGrantedNow: actuallyGranted, baselineCreated, detectedReset };
  }
}

export const arenaWinsService = new ArenaWinsService();

// Helper conveniente para testes: valida args obrigatorios.
export function assertArenaWinsRuntimeConfigured() {
  if (env.BATTLE_PASS_ARENA_WINS_PER_BLOCK <= 0) {
    throw new AppError(400, "BAD_REQUEST", "BATTLE_PASS_ARENA_WINS_PER_BLOCK invalido.");
  }
}
