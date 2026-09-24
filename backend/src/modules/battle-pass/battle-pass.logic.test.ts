import assert from "node:assert/strict";
import test from "node:test";

import {
  BATTLE_PASS_TOTAL_LEVELS,
  BATTLE_PASS_XP_PER_LEVEL,
  calculateBattlePassProgress,
  getBattlePassClaimBlockedReason,
  getBattlePassRewardState,
  hasBattlePassDiscordRequirement,
  isBattlePassLevel
} from "./battle-pass.logic.js";

test("nivel 1 comeca em 0 XP e 100 XP avanca um nivel", () => {
  assert.equal(calculateBattlePassProgress(0).currentLevel, 1);
  assert.equal(calculateBattlePassProgress(BATTLE_PASS_XP_PER_LEVEL).currentLevel, 2);
});

test("2500 XP concluem nivel 25 sem ultrapassar o limite", () => {
  const maxXp = BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_XP_PER_LEVEL;

  assert.equal(calculateBattlePassProgress(maxXp).currentLevel, BATTLE_PASS_TOTAL_LEVELS);
  assert.equal(calculateBattlePassProgress(maxXp + 500).currentLevel, BATTLE_PASS_TOTAL_LEVELS);
  assert.equal(calculateBattlePassProgress(maxXp + 500).currentXp, maxXp);
});

test("limites do Passe permanecem configurados para 25 niveis, sem teto diario de XP", () => {
  assert.equal(BATTLE_PASS_TOTAL_LEVELS, 25);
  assert.equal(BATTLE_PASS_XP_PER_LEVEL, 100);
});

test("validacao de nivel aceita somente 1 ate 25", () => {
  assert.equal(isBattlePassLevel(1), true);
  assert.equal(isBattlePassLevel(25), true);
  assert.equal(isBattlePassLevel(0), false);
  assert.equal(isBattlePassLevel(26), false);
});

test("Discord conectado e exigido como fonte de verdade", () => {
  assert.equal(hasBattlePassDiscordRequirement(null), false);
  assert.equal(hasBattlePassDiscordRequirement(undefined), false);
  assert.equal(hasBattlePassDiscordRequirement("123456789012345678"), true);
});

test("estado visual de recompensa nao esconde cards por Discord ou start", () => {
  assert.equal(getBattlePassRewardState({
    claimed: true,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "CLAIMED");
  assert.equal(getBattlePassRewardState({
    claimed: false,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "AVAILABLE");
  assert.equal(getBattlePassRewardState({
    claimed: false,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "AVAILABLE");
  assert.equal(getBattlePassRewardState({
    claimed: false,
    level: 2,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "LOCKED");
  assert.equal(getBattlePassRewardState({
    claimed: false,
    level: 1,
    track: "PREMIUM",
    currentLevel: 1,
    premiumActive: false
  }), "PREMIUM_REQUIRED");
  assert.equal(getBattlePassRewardState({
    claimed: false,
    level: 1,
    track: "PREMIUM",
    currentLevel: 1,
    premiumActive: true
  }), "AVAILABLE");
});

test("bloqueio de claim separa Discord, start, Premium, nivel e conta do jogo", () => {
  assert.equal(getBattlePassClaimBlockedReason({
    claimed: false,
    discordLinked: false,
    gameAccountLinked: true,
    started: true,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "DISCORD_REQUIRED");
  assert.equal(getBattlePassClaimBlockedReason({
    claimed: false,
    discordLinked: true,
    gameAccountLinked: true,
    started: false,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "NOT_STARTED");
  assert.equal(getBattlePassClaimBlockedReason({
    claimed: false,
    discordLinked: true,
    gameAccountLinked: true,
    started: true,
    level: 2,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "LEVEL_LOCKED");
  assert.equal(getBattlePassClaimBlockedReason({
    claimed: false,
    discordLinked: true,
    gameAccountLinked: true,
    started: true,
    level: 1,
    track: "PREMIUM",
    currentLevel: 1,
    premiumActive: false
  }), "PREMIUM_REQUIRED");
  assert.equal(getBattlePassClaimBlockedReason({
    claimed: false,
    discordLinked: true,
    gameAccountLinked: false,
    started: true,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "GAME_ACCOUNT_REQUIRED");
  assert.equal(getBattlePassClaimBlockedReason({
    claimed: false,
    discordLinked: true,
    gameAccountLinked: true,
    started: true,
    level: 1,
    track: "FREE",
    currentLevel: 1,
    premiumActive: false
  }), "NONE");
});

test("compra do Premium nao altera o estado das recompensas gratuitas", () => {
  for (const level of [1, 5, 6, 30]) {
    for (const claimed of [false, true]) {
      const base = { claimed, level, track: "FREE" as const, currentLevel: 5 };
      assert.equal(
        getBattlePassRewardState({ ...base, premiumActive: false }),
        getBattlePassRewardState({ ...base, premiumActive: true })
      );
    }
  }
  // Premium ativo nao pula a progressao: nivel nao alcancado continua bloqueado.
  assert.equal(
    getBattlePassRewardState({ claimed: false, level: 6, track: "PREMIUM", currentLevel: 5, premiumActive: true }),
    "LOCKED"
  );
  assert.equal(
    getBattlePassRewardState({ claimed: false, level: 5, track: "PREMIUM", currentLevel: 5, premiumActive: true }),
    "AVAILABLE"
  );
});
