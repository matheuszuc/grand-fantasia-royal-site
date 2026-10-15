import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { env } from "../../config/env.js";
import { gfDatabaseService, type ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";
import { computeSeasonEntries, dedupeCharacterRows, findRenamedCharactersToReanchor, RANKING_ID_JOIN_REANCHOR_KEY, reanchoredBaseline, derivedQuits, observeCharacter, rawCounts, type ObservedSeasonState, type RawCounts } from "./ranking-season.js";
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

  async getRanking(search: string | undefined, options: { database?: RankingDatabase } = {}): Promise<SeasonRankingEntry[]> {
    if (options.database) return this.readRanking(search, options);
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

  // Leitura pura: nunca escreve. O acumulo entre zeramentos e persistido somente pela
  // leitura periodica (observeArenaCounters); aqui a mesma formula e aplicada em memoria.
  private async readRanking(
    search: string | undefined,
    { database = prisma }: { database?: RankingDatabase } = {}
  ): Promise<SeasonRankingEntry[]> {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) return [];
    const normalized = typeof search === "string" && search.trim() ? search.trim() : null;
    const characters = await gfDatabaseService.getActiveRankingCharacters(normalized, 5_000);
    let baselines = await database.rankingSeasonBaseline.findMany({
      where: { characterId: { in: characters.map(row => row.character_id) } }, take: 5_000
    });
    // Ate a reancoragem persistida rodar (primeiro ciclo apos o deploy), aplica a mesma
    // regra em memoria para nao exibir a carreira de renomeados como ganho da season.
    if (!(await database.dataMigrationMarker.findUnique({ where: { key: RANKING_ID_JOIN_REANCHOR_KEY } }))) {
      const reanchored = new Map(findRenamedCharactersToReanchor(characters, baselines).map((entry) => [entry.characterId, reanchoredBaseline(entry)]));
      if (reanchored.size > 0) {
        baselines = [...baselines.filter((row) => !reanchored.has(row.characterId)), ...reanchored.values()] as typeof baselines;
      }
    }
    return computeSeasonEntries(characters, baselines).entries;
  }

  // Leitura periodica (somente SELECT no GF DB). Registra os ultimos totais vistos e,
  // quando algum contador cai (zeramento da arena), move os pontos da season para
  // carried. Na primeira execucao apos o deploy apenas preenche lastSeen: a pontuacao
  // exibida permanece identica. Personagens novos ganham linha com base zero.
  async observeArenaCounters(input: { now?: Date } = {}) {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) return null;
    const now = input.now ?? new Date();
    const result = await prisma.$transaction(async (tx) => {
      await this.acquireOperationLock(tx);
      const { characters, duplicatedCharacterIds } = dedupeCharacterRows(await gfDatabaseService.getActiveRankingCharacters(null));
      if (duplicatedCharacterIds.size > 0) {
        console.warn("ranking observe: mais de uma linha de arena para o mesmo personagem; reset nao sera detectado nessa leitura", { characterIds: [...duplicatedCharacterIds] });
      }
      let baselines = await tx.rankingSeasonBaseline.findMany();
      const seasonStartedAt = baselines.reduce<Date | null>((latest, row) => !latest || row.seasonStartedAt > latest ? row.seasonStartedAt : latest, null) ?? now;
      const reanchored = await this.reanchorRenamedCharacters(tx, characters, baselines, seasonStartedAt, now);
      if (reanchored > 0) baselines = await tx.rankingSeasonBaseline.findMany();
      const byCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));
      let created = 0; let resets = 0; let initialized = 0; let updated = 0;
      for (const character of characters) {
        const baseline = byCharacter.get(character.character_id);
        // Leitura ambigua: nao detecta zeramento nem altera o baseline existente.
        if (baseline && duplicatedCharacterIds.has(character.character_id)) continue;
        const state = observeCharacter(character, baseline);
        if (!baseline) {
          created++;
          await tx.rankingSeasonBaseline.create({ data: { characterId: character.character_id, seasonStartedAt, lastSeenAt: now, ...stateColumns(state) } });
          continue;
        }
        if (baseline.lastSeenWinCount == null) initialized++;
        if (state.resetDetected) resets++;
        const unchanged = !state.resetDetected && baseline.lastSeenJoinCount === state.lastSeen.joinCount &&
          baseline.lastSeenWinCount === state.lastSeen.winCount && baseline.lastSeenLoseCount === state.lastSeen.loseCount &&
          baseline.lastSeenMvpCount === state.lastSeen.mvpCount;
        if (unchanged) continue;
        updated++;
        await tx.rankingSeasonBaseline.update({ where: { characterId: character.character_id }, data: { ...stateColumns(state), lastSeenAt: now } });
      }
      return { characters: characters.length, created, updated, initialized, resets, reanchored };
    }, { maxWait: 5_000, timeout: 120_000 });
    if (result.created || result.resets || result.reanchored) this.publicCache.clear();
    return result;
  }

  // Reancoragem unica (ver findRenamedCharactersToReanchor). Roda dentro da transacao
  // e do lock da leitura periodica; o marcador garante que nunca roda de novo.
  private async reanchorRenamedCharacters(
    tx: Prisma.TransactionClient,
    characters: ActiveRankingCharacterRow[],
    baselines: Parameters<typeof findRenamedCharactersToReanchor>[1],
    seasonStartedAt: Date,
    now: Date
  ) {
    if (await tx.dataMigrationMarker.findUnique({ where: { key: RANKING_ID_JOIN_REANCHOR_KEY } })) return 0;
    const targets = findRenamedCharactersToReanchor(characters, baselines);
    const existing = new Set(baselines.map((row) => row.characterId));
    for (const target of targets) {
      const columns = { ...stateColumns({ characterId: target.characterId, base: target.counts, carried: ZERO_RAW, lastSeen: target.counts, resetDetected: false }), lastSeenAt: now };
      if (existing.has(target.characterId)) {
        await tx.rankingSeasonBaseline.update({ where: { characterId: target.characterId }, data: columns });
      } else {
        await tx.rankingSeasonBaseline.create({ data: { characterId: target.characterId, seasonStartedAt, ...columns } });
      }
    }
    const details = targets.map((target) => ({ characterId: target.characterId, playerName: target.playerName, ...target.counts }));
    await tx.dataMigrationMarker.create({ data: { key: RANKING_ID_JOIN_REANCHOR_KEY, details } });
    console.warn("ranking: reancoragem unica de personagens renomeados (join por id)", { reanchored: details });
    return targets.length;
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

  // Foto historica da classificacao (cron de domingo). Nunca altera baselines nem
  // pontos guardados; o reset manual reaproveita a mesma etapa antes de zerar.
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
        this.getRanking(undefined, { database: tx }),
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
    // Somente leitura: o fechamento nunca altera baselines nem pontos guardados.
    const ranking = computeSeasonEntries(
      characters ?? await gfDatabaseService.getActiveRankingCharacters(null),
      await tx.rankingSeasonBaseline.findMany()
    ).entries;
    const snapshot = ranking.slice(0, 50).map((entry, index) => ({ position: index + 1, ...entry }));
    const history = await tx.rankingSeasonHistory.create({
      data: { periodStart: previousBaseline?.seasonStartedAt ?? defaultPeriodStart(now), periodEnd: now, snapshot, source: input.source, initiatedBy: input.initiatedBy }
    });
    return { historyEntries: snapshot.length, savedAt: history.savedAt };
  }

  // Reset manual da season: nova base = totais atuais e zera tambem os pontos guardados,
  // inclusive de personagens que nao aparecem mais (excluidos) no GF DB.
  private async updateRankingBaselines(
    tx: Prisma.TransactionClient,
    startedAt: Date,
    currentCharacters?: ActiveRankingCharacterRow[]
  ) {
    const { characters } = dedupeCharacterRows(currentCharacters ?? await gfDatabaseService.getActiveRankingCharacters(null));
    await tx.rankingSeasonBaseline.updateMany({
      data: { carriedJoinCount: 0, carriedWinCount: 0, carriedLoseCount: 0, carriedMvpCount: 0, carriedQuitCount: 0 }
    });
    // Personagens fora da leitura (excluidos): a nova base e o ultimo total visto, para
    // que uma restauracao nao traga de volta pontos da season encerrada.
    const activeIds = new Set(characters.map((character) => character.character_id));
    const missing = (await tx.rankingSeasonBaseline.findMany()).filter((row) => !activeIds.has(row.characterId));
    for (const row of missing) {
      await tx.rankingSeasonBaseline.update({
        where: { characterId: row.characterId },
        data: {
          winCount: row.lastSeenWinCount ?? row.winCount, loseCount: row.lastSeenLoseCount ?? row.loseCount,
          mvpCount: row.lastSeenMvpCount ?? row.mvpCount, quitCount: row.lastSeenQuitCount ?? row.quitCount,
          joinCount: row.lastSeenJoinCount ?? row.joinCount, seasonStartedAt: startedAt
        }
      });
    }
    for (const character of characters) {
      const current = rawCounts(character);
      const columns = {
        ...stateColumns({ characterId: character.character_id, base: current, carried: ZERO_RAW, lastSeen: current, resetDetected: false }),
        lastSeenAt: startedAt, seasonStartedAt: startedAt
      };
      await tx.rankingSeasonBaseline.upsert({
        where: { characterId: character.character_id },
        create: { characterId: character.character_id, ...columns },
        update: columns
      });
    }
    return { seasonStartedAt: startedAt, players: characters.length };
  }
}

const ZERO_RAW: RawCounts = { joinCount: 0, winCount: 0, loseCount: 0, mvpCount: 0 };

// Persiste os contadores brutos (join incluso). As colunas *_quit_count sao apenas o valor
// derivado, mantido para leitura humana/compatibilidade; nenhuma logica depende delas.
function stateColumns(state: ObservedSeasonState) {
  return {
    joinCount: state.base.joinCount, winCount: state.base.winCount, loseCount: state.base.loseCount,
    mvpCount: state.base.mvpCount, quitCount: derivedQuits(state.base),
    carriedJoinCount: state.carried.joinCount, carriedWinCount: state.carried.winCount, carriedLoseCount: state.carried.loseCount,
    carriedMvpCount: state.carried.mvpCount, carriedQuitCount: derivedQuits(state.carried),
    lastSeenJoinCount: state.lastSeen.joinCount, lastSeenWinCount: state.lastSeen.winCount, lastSeenLoseCount: state.lastSeen.loseCount,
    lastSeenMvpCount: state.lastSeen.mvpCount, lastSeenQuitCount: derivedQuits(state.lastSeen)
  };
}

export const rankingSeasonService = new RankingSeasonService();
