import test from "node:test";
import assert from "node:assert/strict";
import { computeSeasonEntries } from "./ranking-season.js";

test("inclui personagens ativos zerados quando battlefield_career e baseline estao vazios", () => {
  const result = computeSeasonEntries([
    { character_id: 2, player_name: "Zeta", player_class: 0, join_count: 0, win_count: 0, lose_count: 0, mvp_count: 0 },
    { character_id: 1, player_name: "Alpha", player_class: 0, join_count: 0, win_count: 0, lose_count: 0, mvp_count: 0 }
  ], []);
  assert.deepEqual(result.entries.map(({ playerName, points }) => ({ playerName, points })), [
    { playerName: "Alpha", points: 0 }, { playerName: "Zeta", points: 0 }
  ]);
});

test("reancora o personagem quando o reset do jogo reduz qualquer contador", () => {
  const result = computeSeasonEntries([{ character_id: 1, player_name: "Alpha", player_class: 1, join_count: 1, win_count: 1, lose_count: 0, mvp_count: 0 }], [
    { characterId: 1, winCount: 5, loseCount: 1, mvpCount: 1, quitCount: 0 }
  ]);
  assert.equal(result.entries[0]!.points, 2);
  assert.deepEqual(result.reanchorCharacterIds, [1]);
});

test("preserva a formula oficial e o desempate por nome", () => {
  const result = computeSeasonEntries([
    { character_id: 1, player_name: "Zeta", player_class: 1, join_count: 10, win_count: 6, lose_count: 2, mvp_count: 3 },
    { character_id: 2, player_name: "Alpha", player_class: 2, join_count: 4, win_count: 2, lose_count: 1, mvp_count: 2 }
  ], [
    { characterId: 1, winCount: 4, loseCount: 1, mvpCount: 1, quitCount: 1 },
    { characterId: 2, winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0 }
  ]);
  assert.deepEqual(result.entries.map(({ playerName, points }) => ({ playerName, points })), [
    { playerName: "Alpha", points: 0 },
    { playerName: "Zeta", points: 0 }
  ]);
});
