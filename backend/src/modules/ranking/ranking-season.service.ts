import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { env } from "../../config/env.js";
import { gfDatabaseService, type ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";
import { careerCounts, computeSeasonEntries } from "./ranking-season.js";
import { expectedSnapshotDate, toRankingCalendarDate } from "./ranking-season-calendar.js";
import { isSameDay } from "date-fns";

export type SeasonRankingEntry = {
  characterId: number;
  playerName: string;
  playerClass: number;
  points: number;
  winCount: number;
  loseCount: number;
  mvpCount: number;
  quitCount: number;
};

type ResetSource = "automatic" | "manual";
const RESET_COOLDOWN_MS = 5 * 60 * 1000;

function defaultPeriodStart(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export class RankingSeasonService {
  async getRanking(
    search: string | undefined,
    { allowReanchor = false }: { allowReanchor?: boolean } = {}
  ): Promise<SeasonRankingEntry[]> {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) return [];
    const normalized = typeof search === "string" && search.trim() ? search.trim() : null;
    const [characters, baselines] = await Promise.all([
      gfDatabaseService.getActiveRankingCharacters(normalized, 5_000),
      prisma.rankingSeasonBaseline.findMany()
    ]);
    const calculated = computeSeasonEntries(characters, baselines);
    const baselineByCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));

    if (allowReanchor && calculated.reanchorCharacterIds.length) {
      await prisma.$transaction(calculated.reanchorCharacterIds.map((characterId) => {
        const character = characters.find((row) => row.character_id === characterId)!;
        const values = careerCounts(character);
        const seasonStartedAt = baselineByCharacter.get(characterId)!.seasonStartedAt;
        return prisma.rankingSeasonBaseline.upsert({
        where: { characterId },
        create: { characterId, ...values, seasonStartedAt },
        update: { ...values }
        });
      }));
    }
    return calculated.entries;
  }

  async resetRankingSeason(input: { source: ResetSource; initiatedBy?: string; now?: Date }) {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Banco GF nao configurado para o reset do ranking.");
    }
    const now = input.now ?? new Date();
    const last = await prisma.rankingSeasonHistory.findFirst({ orderBy: { savedAt: "desc" }, select: { savedAt: true } });
    if (last && now.getTime() - last.savedAt.getTime() < RESET_COOLDOWN_MS) {
      throw new AppError(409, "CONFLICT", "O ranking foi resetado ha menos de cinco minutos.");
    }

    const captured = await this.captureRankingSeasonSnapshot(input);
    return this.resetRankingBaseline({ ...input, requiredSnapshotAt: captured.savedAt });
  }

  // Fecha somente a classificacao. O cron chama no domingo anterior ao reset do GF;
  // o botao manual reaproveita a mesma etapa imediatamente antes do reset de baseline.
  async captureRankingSeasonSnapshot(input: { source: ResetSource; initiatedBy?: string; now?: Date }) {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Banco GF nao configurado para o snapshot do ranking.");
    }
    const now = input.now ?? new Date();
    const [ranking, previousBaseline] = await Promise.all([
      this.getRanking(undefined, { allowReanchor: true }),
      prisma.rankingSeasonBaseline.findFirst({ orderBy: { seasonStartedAt: "asc" }, select: { seasonStartedAt: true } })
    ]);
    const snapshot = ranking.slice(0, 50).map((entry, index) => ({ position: index + 1, ...entry }));
    const history = await prisma.rankingSeasonHistory.create({
      data: { periodStart: previousBaseline?.seasonStartedAt ?? defaultPeriodStart(now), periodEnd: now, snapshot, source: input.source, initiatedBy: input.initiatedBy }
    });
    return { historyEntries: snapshot.length, savedAt: history.savedAt };
  }

  // Atualiza somente os baselines, mas nunca sem a fotografia final esperada.
  async resetRankingBaseline(input: {
    source: ResetSource;
    initiatedBy?: string;
    now?: Date;
    requiredSnapshotAt?: Date;
  }) {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Banco GF nao configurado para o reset do ranking.");
    }
    const now = input.now ?? new Date();
    const preliminaryLatest = await prisma.rankingSeasonHistory.findFirst({
      orderBy: { savedAt: "desc" },
      select: { savedAt: true }
    });
    const preliminarySnapshotValid = input.requiredSnapshotAt
      ? Boolean(preliminaryLatest && preliminaryLatest.savedAt.getTime() === input.requiredSnapshotAt.getTime())
      : Boolean(
          preliminaryLatest &&
            isSameDay(
              toRankingCalendarDate(preliminaryLatest.savedAt),
              expectedSnapshotDate(toRankingCalendarDate(now))
            )
        );
    if (!preliminarySnapshotValid) {
      console.error("ranking season reset blocked: expected snapshot is missing or stale");
      throw new AppError(
        409,
        "CONFLICT",
        "Snapshot final da temporada ausente ou desatualizado. Execute o snapshot antes do reset."
      );
    }

    const startedAt = now;
    let playerCount = 0;
    await prisma.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_xact_lock(hashtext('ranking-season-reset')) AS acquired
      `;
      if (!lock?.acquired) {
        throw new AppError(409, "CONFLICT", "Reset do ranking ja esta em execucao.");
      }

      const latestBaseline = await tx.rankingSeasonBaseline.findFirst({
        orderBy: { seasonStartedAt: "desc" },
        select: { seasonStartedAt: true }
      });
      if (latestBaseline && now.getTime() - latestBaseline.seasonStartedAt.getTime() < RESET_COOLDOWN_MS) {
        throw new AppError(409, "CONFLICT", "O ranking foi resetado ha menos de cinco minutos.");
      }

      const latest = await tx.rankingSeasonHistory.findFirst({
        orderBy: { savedAt: "desc" },
        select: { savedAt: true }
      });
      const snapshotValid = input.requiredSnapshotAt
        ? Boolean(latest && latest.savedAt.getTime() === input.requiredSnapshotAt.getTime())
        : Boolean(
            latest &&
              isSameDay(
                toRankingCalendarDate(latest.savedAt),
                expectedSnapshotDate(toRankingCalendarDate(now))
              )
          );
      if (!snapshotValid) {
        console.error("ranking season reset blocked: expected snapshot is missing or stale");
        throw new AppError(
          409,
          "CONFLICT",
          "Snapshot final da temporada ausente ou desatualizado. Execute o snapshot antes do reset."
        );
      }

      const characters = await gfDatabaseService.getActiveRankingCharacters(null);
      playerCount = characters.length;
      for (const character of characters) {
        await tx.rankingSeasonBaseline.upsert({
          where: { characterId: character.character_id },
          create: { characterId: character.character_id, ...careerCounts(character), seasonStartedAt: startedAt },
          update: { ...careerCounts(character), seasonStartedAt: startedAt }
        });
      }
    });
    return { seasonStartedAt: startedAt, players: playerCount };
  }

  async getHistory() {
    return prisma.rankingSeasonHistory.findMany({ orderBy: { savedAt: "desc" } });
  }
}

export const rankingSeasonService = new RankingSeasonService();
