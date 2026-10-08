import type { ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";

export type Counts = { winCount: number; loseCount: number; mvpCount: number; quitCount: number };
// carried*: pontos da season guardados antes de um zeramento da arena do jogo.
// lastSeen*: ultimos totais de carreira lidos do GF DB (null = ainda nao observado).
export type SeasonBaselineCounts = Counts & {
  characterId: number;
  carriedWinCount?: number;
  carriedLoseCount?: number;
  carriedMvpCount?: number;
  carriedQuitCount?: number;
  lastSeenWinCount?: number | null;
  lastSeenLoseCount?: number | null;
  lastSeenMvpCount?: number | null;
  lastSeenQuitCount?: number | null;
};
export type ComputedSeasonEntry = { characterId: number; playerName: string; playerClass: number; points: number; winCount: number; loseCount: number; mvpCount: number; quitCount: number };
// Estado persistido por personagem depois de uma observacao.
export type ObservedSeasonState = { characterId: number; base: Counts; carried: Counts; lastSeen: Counts; resetDetected: boolean };

const KEYS = ["winCount", "loseCount", "mvpCount", "quitCount"] as const;
const ZERO: Counts = { winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0 };

export function careerCounts(row: ActiveRankingCharacterRow): Counts {
  return {
    winCount: row.win_count,
    loseCount: row.lose_count,
    mvpCount: row.mvp_count,
    quitCount: Math.max(0, row.join_count - row.win_count - row.lose_count)
  };
}

export function seasonPoints(counts: Counts) {
  return counts.winCount * 2 - counts.loseCount * 3 + counts.mvpCount - counts.quitCount * 3;
}

function carriedOf(baseline: SeasonBaselineCounts): Counts {
  return {
    winCount: baseline.carriedWinCount ?? 0,
    loseCount: baseline.carriedLoseCount ?? 0,
    mvpCount: baseline.carriedMvpCount ?? 0,
    quitCount: baseline.carriedQuitCount ?? 0
  };
}

// Sem observacao anterior, o proprio baseline e a ultima referencia conhecida. Isso
// mantem a pontuacao identica ao modelo antigo na primeira leitura apos o deploy.
function lastSeenOf(baseline: SeasonBaselineCounts): Counts {
  return {
    winCount: baseline.lastSeenWinCount ?? baseline.winCount,
    loseCount: baseline.lastSeenLoseCount ?? baseline.loseCount,
    mvpCount: baseline.lastSeenMvpCount ?? baseline.mvpCount,
    quitCount: baseline.lastSeenQuitCount ?? baseline.quitCount
  };
}

// Detecta zeramento por queda de qualquer contador (sem calendario). Quando ocorre, o
// que foi ganho na season ate a ultima leitura (lastSeen - base) vai para carried e a
// nova base passa a ser zero: o zeramento do jogo vira nova base, nao perda de pontos.
// Personagem sem baseline (novo) conta a carreira inteira, como antes.
export function observeCharacter(character: ActiveRankingCharacterRow, baseline: SeasonBaselineCounts | undefined): ObservedSeasonState {
  const current = careerCounts(character);
  if (!baseline) return { characterId: character.character_id, base: { ...ZERO }, carried: { ...ZERO }, lastSeen: current, resetDetected: false };
  const lastSeen = lastSeenOf(baseline);
  const carried = carriedOf(baseline);
  const base: Counts = { winCount: baseline.winCount, loseCount: baseline.loseCount, mvpCount: baseline.mvpCount, quitCount: baseline.quitCount };
  const resetDetected = KEYS.some((key) => current[key] < lastSeen[key]);
  if (!resetDetected) return { characterId: character.character_id, base, carried, lastSeen: current, resetDetected };
  const nextCarried = { ...carried };
  for (const key of KEYS) nextCarried[key] += Math.max(0, lastSeen[key] - base[key]);
  return { characterId: character.character_id, base: { ...ZERO }, carried: nextCarried, lastSeen: current, resetDetected };
}

export function seasonCounts(state: ObservedSeasonState): Counts {
  const result = { ...ZERO };
  for (const key of KEYS) result[key] = state.carried[key] + Math.max(0, state.lastSeen[key] - state.base[key]);
  return result;
}

export function computeSeasonEntries(characters: ActiveRankingCharacterRow[], baselines: SeasonBaselineCounts[]) {
  const baselineByCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));
  const reanchorCharacterIds: number[] = [];
  const entries: ComputedSeasonEntry[] = characters.map((character) => {
    const state = observeCharacter(character, baselineByCharacter.get(character.character_id));
    if (state.resetDetected) reanchorCharacterIds.push(character.character_id);
    const counts = seasonCounts(state);
    return { characterId: character.character_id, playerName: character.player_name, playerClass: Number(character.player_class), points: seasonPoints(counts), ...counts };
  });
  return { entries: entries.sort((a, b) => b.points - a.points || a.playerName.localeCompare(b.playerName, "pt-BR")), reanchorCharacterIds };
}
