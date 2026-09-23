import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { env } from "../../config/env.js";
import { gfDatabaseService, type ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";
import { careerCounts, computeSeasonEntries } from "./ranking-season.js";
import { expectedSnapshotDate, toRankingCalendarDate } from "./ranking-season-calendar.js";
import { isSameDay } from "date-fns";
import type { Prisma } from "@prisma/client";
import { getClassName } from "./class-map.js";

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
const ADMIN_SNAPSHOT_COOLDOWN_MS = 10 * 1000;
const MAX_ADMIN_SNAPSHOTS = 500;
const RANKING_OPERATION_LOCK = "ranking-season-operation";
type RankingDatabase = typeof prisma | Prisma.TransactionClient;

function defaultPeriodStart(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export class RankingSeasonService {
  private readonly publicCache = new Map<string, { expiresAt: number; value: Promise<SeasonRankingEntry[]> }>();
  private publicReads = 0;

  async getRanking(search: string | undefined, options: { allowReanchor?: boolean; database?: RankingDatabase } = {}): Promise<SeasonRankingEntry[]> {
    if (options.database || options.allowReanchor) return this.readRanking(search, options);
    const key = search?.trim() ?? "";
    const now = Date.now();
    for (const [cachedKey, entry] of this.publicCache) {
      if (entry.expiresAt <= now) this.publicCache.delete(cachedKey);
    }
    const cached = this.publicCache.get(key);
    if (cached) return cached.value;
    if (this.publicReads >= 4) throw new AppError(429, "RATE_LIMITED", "Ranking ocupado. Tente novamente em instantes.");
    if (this.publicCache.size >= 100) this.publicCache.delete(this.publicCache.keys().next().value!);
    this.publicReads++;
    const entry = { expiresAt: now + 10_000, value: Promise.resolve([] as SeasonRankingEntry[]) };
    entry.value = this.readRanking(search, options).catch(error => {
      if (this.publicCache.get(key) === entry) this.publicCache.delete(key);
      throw error;
    }).finally(() => { this.publicReads--; });
    this.publicCache.set(key, entry);
    return entry.value;
  }

  private async readRanking(
    search: string | undefined,
    { allowReanchor = false, database = prisma }: { allowReanchor?: boolean; database?: RankingDatabase } = {}
  ): Promise<SeasonRankingEntry[]> {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) return [];
    const normalized = typeof search === "string" && search.trim() ? search.trim() : null;
    const characters = await gfDatabaseService.getActiveRankingCharacters(normalized, 5_000);
    const baselines = await database.rankingSeasonBaseline.findMany({
      where: { characterId: { in: characters.map(row => row.character_id) } }, take: 5_000
    });
    const calculated = computeSeasonEntries(characters, baselines);
    const baselineByCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));

    if (allowReanchor && calculated.reanchorCharacterIds.length) {
      await Promise.all(calculated.reanchorCharacterIds.map((characterId) => {
        const character = characters.find((row) => row.character_id === characterId)!;
        const values = careerCounts(character);
        const seasonStartedAt = baselineByCharacter.get(characterId)!.seasonStartedAt;
        return database.rankingSeasonBaseline.upsert({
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
    const result = await prisma.$transaction(async (tx) => {
      await this.acquireOperationLock(tx);
      const last = await tx.rankingSeasonHistory.findFirst({ orderBy: { savedAt: "desc" }, select: { savedAt: true } });
      if (last && now.getTime() - last.savedAt.getTime() < RESET_COOLDOWN_MS) {
        throw new AppError(409, "CONFLICT", "O ranking foi resetado ha menos de cinco minutos.");
      }
      // Uma unica leitura do banco do jogo alimenta tanto o historico quanto os novos
      // baselines; assim nao existe janela para os contadores mudarem entre as etapas.
      const characters = await gfDatabaseService.getActiveRankingCharacters(null);
      const captured = await this.captureOfficialSnapshot(tx, input, now, characters);
      const reset = await this.updateRankingBaselines(tx, now, characters);
      return { ...reset, snapshotSavedAt: captured.savedAt, historyEntries: captured.historyEntries };
    }, { maxWait: 5_000, timeout: 60_000 });
    this.publicCache.clear();
    return result;
  }

  // Fecha somente a classificacao. O cron chama no domingo anterior ao reset do GF;
  // o botao manual reaproveita a mesma etapa imediatamente antes do reset de baseline.
  async captureRankingSeasonSnapshot(input: { source: ResetSource; initiatedBy?: string; now?: Date }) {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Banco GF nao configurado para o snapshot do ranking.");
    }
    const now = input.now ?? new Date();
    return prisma.$transaction(async (tx) => {
      await this.acquireOperationLock(tx);
      if (input.source === "automatic") {
        const latest = await tx.rankingSeasonHistory.findFirst({
          where: { source: "automatic" },
          orderBy: { savedAt: "desc" },
          select: { savedAt: true, snapshot: true }
        });
        if (latest && now.getTime() - latest.savedAt.getTime() < RESET_COOLDOWN_MS) {
          return { historyEntries: Array.isArray(latest.snapshot) ? latest.snapshot.length : 0, savedAt: latest.savedAt };
        }
      }
      return this.captureOfficialSnapshot(tx, input, now);
    }, { maxWait: 5_000, timeout: 60_000 });
  }

  // Fotografia privada: usa a formula oficial, mas desabilita explicitamente o
  // reanchor. A unica escrita e o novo registro em ranking_admin_snapshots.
  async captureAdminSnapshot(input: { initiatedBy?: string; now?: Date }) {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Banco GF nao configurado para a fotografia do ranking.");
    }
    const now = input.now ?? new Date();
    return prisma.$transaction(async (tx) => {
      await this.acquireOperationLock(tx);
      const [latest, count] = await Promise.all([
        tx.rankingAdminSnapshot.findFirst({ orderBy: { capturedAt: "desc" }, select: { capturedAt: true } }),
        tx.rankingAdminSnapshot.count()
      ]);
      if (latest && now.getTime() - latest.capturedAt.getTime() < ADMIN_SNAPSHOT_COOLDOWN_MS) {
        throw new AppError(409, "CONFLICT", "Uma fotografia do ranking foi salva ha menos de dez segundos.");
      }
      if (count >= MAX_ADMIN_SNAPSHOTS) {
        throw new AppError(409, "CONFLICT", "Limite de 500 fotografias administrativas atingido.");
      }
      const [ranking, baseline] = await Promise.all([
        this.getRanking(undefined, { allowReanchor: false, database: tx }),
        tx.rankingSeasonBaseline.findFirst({ orderBy: { seasonStartedAt: "desc" }, select: { seasonStartedAt: true } })
      ]);
      // Persiste exatamente a representacao exibida pelo ranking publico, sem
      // identificadores ou contadores internos adicionais.
      const entries = ranking.slice(0, 50).map((entry, index) => ({
        position: index + 1,
        playerName: entry.playerName,
        className: getClassName(entry.playerClass),
        points: entry.points,
        winCount: entry.winCount,
        loseCount: entry.loseCount,
        mvpCount: entry.mvpCount
      }));
      return tx.rankingAdminSnapshot.create({
        data: {
          capturedAt: now,
          capturedBy: input.initiatedBy,
          seasonStartedAt: baseline?.seasonStartedAt,
          playerCount: entries.length,
          ranking: entries
        },
        select: { id: true, capturedAt: true, capturedBy: true, seasonStartedAt: true, playerCount: true }
      });
    }, { maxWait: 5_000, timeout: 60_000 });
  }

  async listAdminSnapshots(page: number, pageSize: number) {
    const [items, total] = await Promise.all([
      prisma.rankingAdminSnapshot.findMany({
        orderBy: { capturedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, capturedAt: true, capturedBy: true, seasonStartedAt: true, playerCount: true }
      }),
      prisma.rankingAdminSnapshot.count()
    ]);
    return { items, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
  }

  async getAdminSnapshot(id: string) {
    const snapshot = await prisma.rankingAdminSnapshot.findUnique({ where: { id } });
    if (!snapshot) throw new AppError(404, "NOT_FOUND", "Fotografia administrativa nao encontrada.");
    return snapshot;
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
    return prisma.$transaction(async (tx) => {
      await this.acquireOperationLock(tx);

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

      return this.updateRankingBaselines(tx, now);
    }, { maxWait: 5_000, timeout: 60_000 });
  }

  async getHistory() {
    return prisma.rankingSeasonHistory.findMany({ orderBy: { savedAt: "desc" } });
  }

  private async acquireOperationLock(tx: Prisma.TransactionClient) {
    const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtext(${RANKING_OPERATION_LOCK})) AS acquired
    `;
    if (!lock?.acquired) throw new AppError(409, "CONFLICT", "Outra operacao do ranking ja esta em execucao.");
  }

  private async captureOfficialSnapshot(
    tx: Prisma.TransactionClient,
    input: { source: ResetSource; initiatedBy?: string },
    now: Date,
    characters?: ActiveRankingCharacterRow[]
  ) {
    const previousBaseline = await tx.rankingSeasonBaseline.findFirst({
      orderBy: { seasonStartedAt: "desc" },
      select: { seasonStartedAt: true }
    });
    const ranking = characters
      ? computeSeasonEntries(characters, await tx.rankingSeasonBaseline.findMany()).entries
      : await this.getRanking(undefined, { allowReanchor: true, database: tx });
    const snapshot = ranking.slice(0, 50).map((entry, index) => ({ position: index + 1, ...entry }));
    const history = await tx.rankingSeasonHistory.create({
      data: { periodStart: previousBaseline?.seasonStartedAt ?? defaultPeriodStart(now), periodEnd: now, snapshot, source: input.source, initiatedBy: input.initiatedBy }
    });
    return { historyEntries: snapshot.length, savedAt: history.savedAt };
  }

  private async updateRankingBaselines(
    tx: Prisma.TransactionClient,
    startedAt: Date,
    currentCharacters?: ActiveRankingCharacterRow[]
  ) {
    const characters = currentCharacters ?? await gfDatabaseService.getActiveRankingCharacters(null);
    for (const character of characters) {
      await tx.rankingSeasonBaseline.upsert({
        where: { characterId: character.character_id },
        create: { characterId: character.character_id, ...careerCounts(character), seasonStartedAt: startedAt },
        update: { ...careerCounts(character), seasonStartedAt: startedAt }
      });
    }
    return { seasonStartedAt: startedAt, players: characters.length };
  }
}

export const rankingSeasonService = new RankingSeasonService();
