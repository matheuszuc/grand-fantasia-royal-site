import type { ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";

export type SeasonBaselineCounts = { characterId: number; winCount: number; loseCount: number; mvpCount: number; quitCount: number };
export type ComputedSeasonEntry = { characterId: number; playerName: string; playerClass: number; points: number; winCount: number; loseCount: number; mvpCount: number; quitCount: number };

export function careerCounts(row: ActiveRankingCharacterRow) {
  return {
    winCount: row.win_count,
    loseCount: row.lose_count,
    mvpCount: row.mvp_count,
    quitCount: Math.max(0, row.join_count - row.win_count - row.lose_count)
  };
}

export function computeSeasonEntries(characters: ActiveRankingCharacterRow[], baselines: SeasonBaselineCounts[]) {
  const baselineByCharacter = new Map(baselines.map((baseline) => [baseline.characterId, baseline]));
  const reanchorCharacterIds: number[] = [];
  const entries = characters.map((character) => {
    const current = careerCounts(character);
    const baseline = baselineByCharacter.get(character.character_id);
    const resetDetected = Boolean(baseline && (current.winCount < baseline.winCount || current.loseCount < baseline.loseCount || current.mvpCount < baseline.mvpCount || current.quitCount < baseline.quitCount));
    if (resetDetected) reanchorCharacterIds.push(character.character_id);
    const base = resetDetected || !baseline ? { winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0 } : baseline;
    const winCount = current.winCount - base.winCount;
    const loseCount = current.loseCount - base.loseCount;
    const mvpCount = current.mvpCount - base.mvpCount;
    const quitCount = current.quitCount - base.quitCount;
    return { characterId: character.character_id, playerName: character.player_name, playerClass: Number(character.player_class), points: winCount * 2 - loseCount * 3 + mvpCount - quitCount * 3, winCount, loseCount, mvpCount, quitCount };
  });
  return { entries: entries.sort((a, b) => b.points - a.points || a.playerName.localeCompare(b.playerName, "pt-BR")), reanchorCharacterIds };
}
