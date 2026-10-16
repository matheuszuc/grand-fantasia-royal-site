import { prisma } from "../../database/prisma.js";
import { profileService } from "../profile/profile.service.js";
import { getClassName } from "./class-map.js";
import { rankingSeasonService } from "./ranking-season.service.js";

export type RankingEntry = {
  position: number;
  playerName: string;
  className: string;
  points: number;
  winCount: number;
  loseCount: number;
  mvpCount: number;
  // Avatar escolhido no painel pelo dono do personagem (null = sem avatar).
  avatarKey?: string | null;
};

export type MonthlyRankingResult = {
  // Mantido temporariamente por compatibilidade da resposta publica. A season agora
  // fica sempre disponivel e nao depende mais do snapshot do dia 4.
  available: boolean;
  ranking: RankingEntry[];
};

export type ChampionEntry = {
  position: number;
  playerName: string;
  className: string;
  points: number;
  winCount: number;
  loseCount: number;
  mvpCount: number;
  championMonth: number;
  championYear: number;
};

// Avatar do dono de cada personagem. Falha aqui nunca derruba o Hall da Fama.
async function loadAvatars(characterIds: number[]): Promise<Map<number, string>> {
  return profileService.getAvatarsByCharacterIds(characterIds).catch((error) => {
    console.warn("Falha ao carregar avatares do Hall da Fama", { code: (error as { code?: unknown })?.code });
    return new Map<number, string>();
  });
}

export class RankingService {
  // Alias de compatibilidade do ranking publico: aplica a mesma season/baseline.
  async getMvpRanking(search: string | undefined): Promise<RankingEntry[]> {
    try {
      const rows = (await rankingSeasonService.getRanking(search)).slice(0, 50);
      const avatars = await loadAvatars(rows.map((row) => row.characterId));
      return rows.map((row, index) => ({
        position: index + 1,
        playerName: row.playerName,
        className: getClassName(Number(row.playerClass)),
        points: Number(row.points),
        winCount: Number(row.winCount),
        loseCount: Number(row.loseCount),
        mvpCount: Number(row.mvpCount),
        avatarKey: avatars.get(row.characterId) ?? null
      }));
    } catch (error) {
      console.error("Falha ao carregar ranking do Hall da Fama", error);
      return [];
    }
  }

  // Ranking da season corrente: todos os personagens ativos, inclusive os que nunca
  // entraram na arena, calculados contra o baseline controlado pelo site.
  async getMonthlyRanking(search: string | undefined): Promise<MonthlyRankingResult> {
    try {
      const ranking = (await rankingSeasonService.getRanking(search)).slice(0, 50);
      const avatars = await loadAvatars(ranking.map((entry) => entry.characterId));
      return {
        available: true,
        ranking: ranking
        .map((entry, index) => ({
          position: index + 1,
          playerName: entry.playerName,
          className: getClassName(entry.playerClass),
          points: entry.points,
          winCount: entry.winCount,
          loseCount: entry.loseCount,
          mvpCount: entry.mvpCount,
          avatarKey: avatars.get(entry.characterId) ?? null
        }))
      };

    } catch (error) {
      console.error("Falha ao carregar ranking mensal", error);
      // O frontend continua estavel mesmo quando o banco do jogo estiver indisponivel.
      return { available: true, ranking: [] };
    }
  }

  // Top 10 campeoes ja congelados de um mes/ano. Default: mes anterior ao atual.
  async getChampions(month: number | undefined, year: number | undefined): Promise<ChampionEntry[]> {
    const target = this.resolveChampionPeriod(month, year);

    const champions = await prisma.rankingMonthlyChampion.findMany({
      where: { championMonth: target.month, championYear: target.year },
      orderBy: { position: "asc" }
    });

    return champions.map((champion) => ({
      position: champion.position,
      playerName: champion.playerName,
      className: getClassName(champion.playerClass),
      points: champion.points,
      winCount: champion.winCount,
      loseCount: champion.loseCount,
      mvpCount: champion.mvpCount,
      championMonth: champion.championMonth,
      championYear: champion.championYear
    }));
  }

  private resolveChampionPeriod(month: number | undefined, year: number | undefined) {
    if (typeof month === "number" && typeof year === "number") {
      return { month, year };
    }

    // Default: mes anterior ao atual.
    const now = new Date();
    const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    return { month: previous.getMonth() + 1, year: previous.getFullYear() };
  }
}

export const rankingService = new RankingService();
