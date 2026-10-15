import type { ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";

export type Counts = { winCount: number; loseCount: number; mvpCount: number; quitCount: number };
// Contadores brutos do jogo. quit NAO e contador do jogo: e derivado (join - win - lose) e
// sobe temporariamente durante uma arena em andamento, entao nunca serve para detectar reset.
export type RawCounts = { joinCount: number; winCount: number; loseCount: number; mvpCount: number };
// carried*: contadores brutos da season guardados antes de um zeramento da arena do jogo.
// lastSeen*: ultimos totais de carreira lidos do GF DB (null = ainda nao observado).
// joinCount ausente (linhas antigas) e reconstruido como quit + win + lose.
export type SeasonBaselineCounts = Counts & {
  characterId: number;
  joinCount?: number | null;
  carriedJoinCount?: number | null;
  carriedWinCount?: number;
  carriedLoseCount?: number;
  carriedMvpCount?: number;
  carriedQuitCount?: number;
  lastSeenJoinCount?: number | null;
  lastSeenWinCount?: number | null;
  lastSeenLoseCount?: number | null;
  lastSeenMvpCount?: number | null;
  lastSeenQuitCount?: number | null;
};
export type ComputedSeasonEntry = { characterId: number; playerName: string; playerClass: number; points: number; winCount: number; loseCount: number; mvpCount: number; quitCount: number };
// Estado persistido por personagem depois de uma observacao.
export type ObservedSeasonState = { characterId: number; base: RawCounts; carried: RawCounts; lastSeen: RawCounts; resetDetected: boolean };

const RAW_KEYS = ["joinCount", "winCount", "loseCount", "mvpCount"] as const;
const ZERO_RAW: RawCounts = { joinCount: 0, winCount: 0, loseCount: 0, mvpCount: 0 };

export function derivedQuits(raw: RawCounts) {
  return Math.max(0, raw.joinCount - raw.winCount - raw.loseCount);
}

export function rawCounts(row: ActiveRankingCharacterRow): RawCounts {
  return { joinCount: row.join_count, winCount: row.win_count, loseCount: row.lose_count, mvpCount: row.mvp_count };
}

export function careerCounts(row: ActiveRankingCharacterRow): Counts {
  return toCounts(rawCounts(row));
}

function toCounts(raw: RawCounts): Counts {
  return { winCount: raw.winCount, loseCount: raw.loseCount, mvpCount: raw.mvpCount, quitCount: derivedQuits(raw) };
}

export function seasonPoints(counts: Counts) {
  return counts.winCount * 2 - counts.loseCount * 3 + counts.mvpCount - counts.quitCount * 3;
}

function baseOf(baseline: SeasonBaselineCounts): RawCounts {
  return {
    joinCount: baseline.joinCount ?? baseline.quitCount + baseline.winCount + baseline.loseCount,
    winCount: baseline.winCount, loseCount: baseline.loseCount, mvpCount: baseline.mvpCount
  };
}

function carriedOf(baseline: SeasonBaselineCounts): RawCounts {
  const winCount = baseline.carriedWinCount ?? 0;
  const loseCount = baseline.carriedLoseCount ?? 0;
  return {
    joinCount: baseline.carriedJoinCount ?? (baseline.carriedQuitCount ?? 0) + winCount + loseCount,
    winCount, loseCount, mvpCount: baseline.carriedMvpCount ?? 0
  };
}

// Sem observacao anterior, o proprio baseline e a ultima referencia conhecida. Isso
// mantem a pontuacao identica ao modelo antigo na primeira leitura apos o deploy.
function lastSeenOf(baseline: SeasonBaselineCounts, base: RawCounts): RawCounts {
  if (baseline.lastSeenWinCount == null) return { ...base };
  const winCount = baseline.lastSeenWinCount;
  const loseCount = baseline.lastSeenLoseCount ?? base.loseCount;
  return {
    joinCount: baseline.lastSeenJoinCount ?? (baseline.lastSeenQuitCount ?? 0) + winCount + loseCount,
    winCount, loseCount, mvpCount: baseline.lastSeenMvpCount ?? base.mvpCount
  };
}

// Detecta zeramento somente por queda de contador BRUTO do jogo (join/win/lose/mvp).
// Quando ocorre, o que foi ganho na season ate a ultima leitura (lastSeen - base) vai
// para carried e a nova base passa a ser zero. Personagem sem baseline conta a carreira.
export function observeCharacter(character: ActiveRankingCharacterRow, baseline: SeasonBaselineCounts | undefined): ObservedSeasonState {
  const current = rawCounts(character);
  if (!baseline) return { characterId: character.character_id, base: { ...ZERO_RAW }, carried: { ...ZERO_RAW }, lastSeen: current, resetDetected: false };
  const base = baseOf(baseline);
  const lastSeen = lastSeenOf(baseline, base);
  const carried = carriedOf(baseline);
  const resetDetected = RAW_KEYS.some((key) => current[key] < lastSeen[key]);
  if (!resetDetected) return { characterId: character.character_id, base, carried, lastSeen: current, resetDetected };
  const nextCarried = { ...carried };
  for (const key of RAW_KEYS) nextCarried[key] += Math.max(0, lastSeen[key] - base[key]);
  return { characterId: character.character_id, base: { ...ZERO_RAW }, carried: nextCarried, lastSeen: current, resetDetected };
}

function observeWithoutReset(character: ActiveRankingCharacterRow, baseline: SeasonBaselineCounts): ObservedSeasonState {
  const base = baseOf(baseline);
  const lastSeen = lastSeenOf(baseline, base);
  const current = rawCounts(character);
  const safe = { ...lastSeen };
  for (const key of RAW_KEYS) safe[key] = Math.max(lastSeen[key], current[key]);
  return { characterId: character.character_id, base, carried: carriedOf(baseline), lastSeen: safe, resetDetected: false };
}

// Quits da season saem dos deltas brutos acumulados, nunca de quits armazenados.
export function seasonRawCounts(state: ObservedSeasonState): RawCounts {
  const result = { ...ZERO_RAW };
  for (const key of RAW_KEYS) result[key] = state.carried[key] + Math.max(0, state.lastSeen[key] - state.base[key]);
  return result;
}

export function seasonCounts(state: ObservedSeasonState): Counts {
  return toCounts(seasonRawCounts(state));
}

// Protecao extra: o join com battlefield_career e por id e nunca deveria repetir um
// personagem, mas se repetir a leitura e ambigua. Fica uma linha por character_id
// (a de maiores contadores, para exibicao) e os ids repetidos sao devolvidos para que
// o chamador nao detecte zeramento a partir dessa leitura.
export function dedupeCharacterRows(rows: ActiveRankingCharacterRow[]) {
  const byId = new Map<number, ActiveRankingCharacterRow>();
  const duplicatedCharacterIds = new Set<number>();
  for (const row of rows) {
    const existing = byId.get(row.character_id);
    if (!existing) { byId.set(row.character_id, row); continue; }
    duplicatedCharacterIds.add(row.character_id);
    const total = (r: ActiveRankingCharacterRow) => r.join_count + r.win_count + r.lose_count + r.mvp_count;
    if (total(row) > total(existing)) byId.set(row.character_id, row);
  }
  return { characters: [...byId.values()], duplicatedCharacterIds };
}

export function computeSeasonEntries(rows: ActiveRankingCharacterRow[], baselines: SeasonBaselineCounts[]) {
  const { characters, duplicatedCharacterIds } = dedupeCharacterRows(rows);
  if (duplicatedCharacterIds.size > 0) {
    console.warn("ranking: mais de uma linha de arena para o mesmo personagem; reset ignorado", { characterIds: [...duplicatedCharacterIds] });
  }
  const baselineByCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));
  const reanchorCharacterIds: number[] = [];
  const entries: ComputedSeasonEntry[] = characters.map((character) => {
    const baseline = baselineByCharacter.get(character.character_id);
    // Leitura ambigua: mostra o estado ja persistido, sem aplicar zeramento.
    const state = baseline && duplicatedCharacterIds.has(character.character_id)
      ? observeWithoutReset(character, baseline)
      : observeCharacter(character, baseline);
    if (state.resetDetected) reanchorCharacterIds.push(character.character_id);
    const counts = seasonCounts(state);
    return { characterId: character.character_id, playerName: character.player_name, playerClass: Number(character.player_class), points: seasonPoints(counts), ...counts };
  });
  return { entries: entries.sort((a, b) => b.points - a.points || a.playerName.localeCompare(b.playerName, "pt-BR")), reanchorCharacterIds };
}

// Reancoragem unica apos a troca do join com battlefield_career de nome para id.
// Personagens renomeados (arena_name_mismatch) nunca casavam pelo nome: o site so
// viu zeros. Ao passar a ler pelo id, a carreira inteira apareceria como ganho da
// season. Para esses, e somente se o baseline nunca teve observacao real (base,
// carried e lastSeen todos zerados/nulos), a nova base passa a ser o total atual.
// Quem ja casava (inclusive com carried) nunca e tocado.
export const RANKING_ID_JOIN_REANCHOR_KEY = "ranking-battlefield-id-join-reanchor";
export type ReanchoredCharacter = { characterId: number; playerName: string; counts: RawCounts };

function isZeroOrNull(values: Array<number | null | undefined>) {
  return values.every((value) => value == null || value === 0);
}

function neverObserved(baseline: SeasonBaselineCounts) {
  return isZeroOrNull([baseline.joinCount, baseline.winCount, baseline.loseCount, baseline.mvpCount, baseline.quitCount]) &&
    isZeroOrNull([baseline.carriedJoinCount, baseline.carriedWinCount, baseline.carriedLoseCount, baseline.carriedMvpCount, baseline.carriedQuitCount]) &&
    isZeroOrNull([baseline.lastSeenJoinCount, baseline.lastSeenWinCount, baseline.lastSeenLoseCount, baseline.lastSeenMvpCount, baseline.lastSeenQuitCount]);
}

export function findRenamedCharactersToReanchor(characters: ActiveRankingCharacterRow[], baselines: SeasonBaselineCounts[]): ReanchoredCharacter[] {
  const byCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));
  const result: ReanchoredCharacter[] = [];
  for (const character of characters) {
    if (character.arena_name_mismatch !== true) continue;
    const counts = rawCounts(character);
    if (RAW_KEYS.every((key) => counts[key] === 0)) continue;
    const baseline = byCharacter.get(character.character_id);
    if (baseline && !neverObserved(baseline)) continue;
    result.push({ characterId: character.character_id, playerName: character.player_name, counts });
  }
  return result;
}

// Baseline equivalente a reancoragem (base = lastSeen = atual, carried = 0), usado na
// leitura publica enquanto a reancoragem persistida ainda nao rodou.
export function reanchoredBaseline(entry: ReanchoredCharacter): SeasonBaselineCounts {
  const { counts } = entry;
  return {
    characterId: entry.characterId, joinCount: counts.joinCount, winCount: counts.winCount, loseCount: counts.loseCount,
    mvpCount: counts.mvpCount, quitCount: derivedQuits(counts),
    carriedJoinCount: 0, carriedWinCount: 0, carriedLoseCount: 0, carriedMvpCount: 0, carriedQuitCount: 0,
    lastSeenJoinCount: counts.joinCount, lastSeenWinCount: counts.winCount, lastSeenLoseCount: counts.loseCount,
    lastSeenMvpCount: counts.mvpCount, lastSeenQuitCount: derivedQuits(counts)
  };
}
