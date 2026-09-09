import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gfDatabaseService, type MissionStateRow } from "../game-delivery/gf-database.service.js";
import { battlePassService } from "./battle-pass.service.js";
import { MISSION_XP_BY_ID } from "./battle-pass.logic.js";
import { invitationsService } from "../invitations/invitations.service.js";

// Traducao do campo "value" (3 bits) devolvido por public.mission_get. Mantida aqui
// para que os testes possam raciocinar sobre os estados sem depender do texto que a
// funcao SQL monta em "result" (que e apenas conveniencia).
export const MISSION_STATE_BY_VALUE: Record<number, string> = {
  0: "None",
  1: "Complete",
  2: "Approval",
  3: "OnGoing",
  4: "OnReward",
  5: "Disable",
  6: "Preview",
  7: "Failed"
};

// Estados que disparam credito de XP.
//
// So "Complete" (1). Justificativa: no fluxo de missao do ZoneServer, "OnGoing" (3)
// e a missao aceita e em andamento; "Approval" (2) e "OnReward" (4) sao etapas
// INTERMEDIARIAS da entrega (objetivos cumpridos aguardando o NPC / recompensa
// pendente de coleta) — o jogador ainda pode abandonar a missao a partir delas, e
// elas nao correspondem ao evento que o antigo gf-mission-watcher detectava nos
// logs (a conclusao efetiva). "Complete" (1) e o unico estado terminal de sucesso,
// e uma missao repetivel so sai dele ao ser reaceita, o que torna a transicao
// "!= Complete -> Complete" exatamente uma entrega. Creditar em Approval/OnReward
// tambem creditaria entregas que nunca se concretizam.
export const MISSION_CREDIT_VALUES: ReadonlySet<number> = new Set([1]);

export function isCreditableMissionValue(value: number) {
  return MISSION_CREDIT_VALUES.has(value);
}

export type MissionStateCheckSummary = {
  usersChecked: number;
  charactersChecked: number;
  missionsProbed: number;
  baselinesCreated: number;
  completionsDetected: number;
  xpGranted: number;
  errors: number;
};

// Missoes elegiveis = interseccao entre a allowlist do ambiente e a tabela de XP.
// Allowlist vazia significa "todas as missoes com XP mapeado".
export function resolveEligibleMissionIds(): number[] {
  const mapped = Object.keys(MISSION_XP_BY_ID).map(Number);
  const raw = (env.BATTLE_PASS_ELIGIBLE_QUEST_IDS ?? "").trim();
  if (!raw) return mapped;

  const allowed = new Set(
    raw
      .split(",")
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isInteger(value) && value >= 0)
  );
  if (allowed.size === 0) return mapped;
  return mapped.filter((missionId) => allowed.has(missionId));
}

// Consolida as linhas devolvidas por mission_get. A funcao faz UNION ALL entre
// final_mission_state1 e final_mission_state2, entao um mesmo player_id pode
// aparecer em mais de um shard. Preferimos qualquer linha que indique conclusao;
// na ausencia dela, a primeira linha. Sem linhas = personagem nunca teve o bloco
// de missoes criado -> tratamos como "None" (0).
export function consolidateMissionRows(rows: MissionStateRow[]): { value: number; result: string } {
  if (rows.length === 0) return { value: 0, result: "None" };
  const completed = rows.find((row) => isCreditableMissionValue(row.value));
  const chosen = completed ?? rows[0]!;
  return {
    value: chosen.value,
    result: chosen.result ?? MISSION_STATE_BY_VALUE[chosen.value] ?? "None"
  };
}

export class MissionStateService {
  // Uma passada completa: le o estado de cada missao elegivel para cada personagem
  // das contas linkadas e credita XP nas transicoes para "Complete". Nunca escreve
  // no banco do jogo — a unica chamada e a funcao STABLE mission_get.
  async runCheck(): Promise<MissionStateCheckSummary> {
    const summary: MissionStateCheckSummary = {
      usersChecked: 0,
      charactersChecked: 0,
      missionsProbed: 0,
      baselinesCreated: 0,
      completionsDetected: 0,
      xpGranted: 0,
      errors: 0
    };

    if (!gfDatabaseService.isConfigured()) {
      console.warn("mission state cron skipped: gf database not configured");
      return summary;
    }

    const missionIds = resolveEligibleMissionIds();
    if (missionIds.length === 0) return summary;

    const linkedAccounts = await prisma.gameAccount.findMany({
      where: { status: "linked" },
      select: { userId: true, gameLogin: true }
    });
    if (linkedAccounts.length === 0) return summary;

    const userByLogin = new Map<string, string>();
    for (const account of linkedAccounts) {
      userByLogin.set(account.gameLogin, account.userId);
    }

    const characters = await gfDatabaseService.getCharacterIdsByAccountLogins(
      linkedAccounts.map((account) => account.gameLogin)
    );

    summary.usersChecked = new Set(linkedAccounts.map((account) => account.userId)).size;

    for (const character of characters) {
      const userId = userByLogin.get(character.account_name);
      if (!userId) continue;
      summary.charactersChecked += 1;

      for (const missionId of missionIds) {
        summary.missionsProbed += 1;
        try {
          const outcome = await this.reconcileMission({
            userId,
            playerId: character.id,
            missionId
          });
          if (outcome.baselineCreated) summary.baselinesCreated += 1;
          if (outcome.completionDetected) summary.completionsDetected += 1;
          summary.xpGranted += outcome.grantedXp;
        } catch (error) {
          summary.errors += 1;
          console.error("mission state cron: mission reconciliation failed", {
            userId,
            playerId: character.id,
            missionId,
            error
          });
        }
      }
    }

    return summary;
  }

  // Reconcilia UMA missao de UM personagem. Credita apenas na transicao de um
  // estado nao-creditavel para um creditavel; um estado que ja estava "Complete"
  // na verificacao anterior nao credita de novo.
  private async reconcileMission(input: { userId: string; playerId: number; missionId: number }) {
    const xpAmount = MISSION_XP_BY_ID[input.missionId];
    if (xpAmount === undefined) {
      return { baselineCreated: false, completionDetected: false, grantedXp: 0 };
    }

    const rows = await gfDatabaseService.getMissionState(input.playerId, input.missionId);
    const current = consolidateMissionRows(rows);
    const now = new Date();

    const existing = await prisma.missionStateBaseline.findUnique({
      where: {
        playerId_missionId: { playerId: input.playerId, missionId: input.missionId }
      }
    });

    // Primeira observacao deste par (personagem, missao): apenas registramos o
    // baseline. Mesmo que ja esteja "Complete", nao creditamos — nao ha como saber
    // se a conclusao aconteceu antes de o mecanismo existir (mesma semantica de
    // baseline usada pelo cron de vitorias de Arena).
    if (!existing) {
      await prisma.missionStateBaseline.create({
        data: {
          userId: input.userId,
          playerId: input.playerId,
          missionId: input.missionId,
          lastValue: current.value,
          lastResult: current.result,
          completionCount: 0,
          lastCheckedAt: now
        }
      });
      return { baselineCreated: true, completionDetected: false, grantedXp: 0 };
    }

    const wasCreditable = isCreditableMissionValue(existing.lastValue);
    const isCreditable = isCreditableMissionValue(current.value);

    // Sem transicao para estado creditavel: so atualizamos o snapshot.
    if (!isCreditable || wasCreditable) {
      if (existing.lastValue !== current.value) {
        await prisma.missionStateBaseline.update({
          where: { id: existing.id },
          data: { lastValue: current.value, lastResult: current.result, lastCheckedAt: now }
        });
      }
      return { baselineCreated: false, completionDetected: false, grantedXp: 0 };
    }

    // Chave de dedup estavel: o indice da conclusao. Se o credito acontecer mas a
    // escrita do baseline falhar, a proxima passada detecta a mesma transicao,
    // reutiliza a MESMA referencia e o unique de BattlePassXpEvent devolve
    // duplicate — sem XP dobrado.
    const completionIndex = existing.completionCount + 1;
    const sourceReference = `mission:${input.missionId}:player-${input.playerId}:completion-${completionIndex}`;

    try {
      await invitationsService.recordMissionActivity(input.userId, sourceReference, now);
    } catch (error) {
      // Rastreamento de convite e auxiliar e nunca pode impedir o credito de XP.
      console.warn("invitation mission activity could not be recorded", { userId: input.userId, error });
    }

    let grantedXp = 0;
    try {
      const result = await battlePassService.grantQuestXpForCompletion(
        input.userId,
        sourceReference,
        xpAmount
      );
      grantedXp = result.grantedXp;
    } catch (error) {
      // Casos esperados (Passe nao iniciado, Discord nao vinculado) nao sao erro:
      // avancamos o snapshot mesmo assim para nao reprocessar eternamente a mesma
      // conclusao. Qualquer outro erro sobe e sera retentado no proximo tick.
      if (
        !(error instanceof AppError) ||
        (error.code !== "BATTLE_PASS_NOT_STARTED" && error.code !== "DISCORD_NOT_LINKED")
      ) {
        throw error;
      }
    }

    // Concorrencia otimista, mesmo padrao do baseline de Arena: a escrita so vale se
    // completionCount ainda for o valor que lemos. Duas execucoes sobrepostas do
    // cron nao inflam o contador (o XP ja era protegido pelo unique do evento).
    const applied = await prisma.missionStateBaseline.updateMany({
      where: { id: existing.id, completionCount: existing.completionCount },
      data: {
        lastValue: current.value,
        lastResult: current.result,
        completionCount: completionIndex,
        lastCheckedAt: now
      }
    });

    if (applied.count === 0) {
      console.warn("mission state cron: baseline changed concurrently, skipping bookkeeping write", {
        userId: input.userId,
        playerId: input.playerId,
        missionId: input.missionId
      });
    }

    return { baselineCreated: false, completionDetected: true, grantedXp };
  }
}

export const missionStateService = new MissionStateService();
