// @deprecated OBSOLETO — substituido pelo polling de mission-state.service.ts.
//
// Este webhook era alimentado pelo processo externo gf-mission-watcher, que rodava
// na VPS do jogo lendo os logs do ZoneServer. Esse processo se perdeu numa migracao
// de VPS e NAO sera reconstruido: a deteccao de missao concluida agora vem do cron
// de polling que le a funcao SQL somente-leitura public.mission_get direto no banco
// do jogo (ver mission-state-cron.service.ts, registrado em server.ts).
//
// O codigo segue aqui apenas ate o novo mecanismo ser validado em producao contra
// uma missao real. Depois disso, este arquivo e a rota /mission-completed em app.ts
// devem ser REMOVIDOS. Nenhum cliente legitimo o chama hoje.

import { timingSafeEqual } from "node:crypto";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { battlePassService } from "./battle-pass.service.js";
import { MISSION_XP_BY_ID } from "./battle-pass.logic.js";
import type { MissionCompletedWebhookBody } from "./mission-webhook.schemas.js";
import { invitationsService } from "../invitations/invitations.service.js";

export type MissionWebhookResult =
  | { applied: true; grantedXp: number }
  | {
      applied: false;
      reason: "duplicate" | "unmapped_mission" | "unlinked_account" | "not_started" | "blocked" | "stale_timestamp";
    };

// Janela de tolerancia para receivedAt. O discriminador de dedup vem do proprio
// corpo da requisicao, entao quem tiver BATTLE_PASS_WEBHOOK_SECRET poderia cunhar
// eventos "novos" indefinidamente so variando o timestamp e preencher uma
// temporada inteira de uma vez. Amarrar receivedAt ao relogio do servidor obriga
// o atacante a operar em tempo real, dentro dos limites diarios ja existentes.
//
// A checagem usa APENAS receivedAt, que o watcher gera em ISO-8601 (com fuso
// explicito, comparavel sem ambiguidade). serverTimestamp NAO e validado: e o
// horario local do servidor do jogo no formato "YYYY/MM/DD HH:mm:ss", sem fuso,
// e compara-lo ao relogio do backend rejeitaria trafego legitimo sempre que os
// dois processos rodassem em fusos diferentes. Ele segue apenas como
// discriminador de dedup.
export function isReceivedAtWithinWindow(
  receivedAt: string | undefined,
  now: number,
  skewMs: number
) {
  if (!receivedAt) return true;
  const parsed = new Date(receivedAt).getTime();
  // Valor nao-ISO/nao-parseavel nao e tratado como ataque: cai no comportamento
  // anterior e segue apenas como discriminador opaco.
  if (Number.isNaN(parsed)) return true;
  return Math.abs(parsed - now) <= skewMs;
}

function safeEqual(expected: string, actual: string) {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Extrai o Bearer token do header Authorization. Retorna null se ausente/malformado.
function extractBearer(header: string | undefined) {
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1]!.trim() : null;
}

function parseEligibleMissionIds(): Set<number> {
  const raw = env.BATTLE_PASS_ELIGIBLE_QUEST_IDS ?? "";
  const ids = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0);
  return new Set(ids);
}

export class MissionWebhookService {
  // Chamado pelo controller com o header bruto. Lanca 401 se o secret bater E o header
  // for invalido; se o secret NAO estiver definido no ambiente, fecha para todo mundo
  // com 503 (evita expor o endpoint sem autenticacao real por engano).
  authorize(authorizationHeader: string | undefined) {
    if (!env.BATTLE_PASS_WEBHOOK_SECRET) {
      throw new AppError(503, "SERVICE_UNAVAILABLE", "Endpoint indisponivel.");
    }
    const token = extractBearer(authorizationHeader);
    if (!token || !safeEqual(env.BATTLE_PASS_WEBHOOK_SECRET, token)) {
      throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
    }
  }

  async handle(payload: MissionCompletedWebhookBody): Promise<MissionWebhookResult> {
    const skewMs = env.BATTLE_PASS_MISSION_MAX_SKEW_MINUTES * 60 * 1000;
    if (!isReceivedAtWithinWindow(payload.receivedAt, Date.now(), skewMs)) {
      return { applied: false, reason: "stale_timestamp" };
    }

    const eligible = parseEligibleMissionIds();

    // Missao nao mapeada -> no-op 200 (nao faz o watcher reenviar).
    if (eligible.size > 0 && !eligible.has(payload.missionId)) {
      return { applied: false, reason: "unmapped_mission" };
    }

    // Sem XP configurado para este missionId (fora da tabela PVE/PVP conhecida) ->
    // mesmo tratamento de no-op, mesmo que a allowlist esteja vazia/desabilitada.
    const xpAmount = MISSION_XP_BY_ID[payload.missionId];
    if (xpAmount === undefined) {
      return { applied: false, reason: "unmapped_mission" };
    }

    // Conta do jogo -> usuario do site. Uma conta pode ter multiplos personagens,
    // mas o vinculo com o site e sempre por account_name/mid (via gameLogin).
    const gameAccount = await prisma.gameAccount.findFirst({
      where: { gameLogin: payload.accountName, status: "linked" },
      select: { userId: true }
    });

    if (!gameAccount) {
      // Conta sem vinculo no site: nao e erro do watcher, so nao ha o que fazer.
      return { applied: false, reason: "unlinked_account" };
    }

    // Chave de dedup: composto (season, user, source, sourceReference). O
    // BattlePassXpEvent ja tem unique constraint, entao reenvio do mesmo evento
    // retorna duplicate=true sem duplicar XP. Missoes PvE (8011-8014) sao
    // repetiveis sem cooldown, entao a chave precisa distinguir ENTREGAS
    // distintas da mesma missao (nao so o par missionId+accountName, que seria
    // identico para toda a temporada e bloquearia XP a partir da 2a entrega).
    // Usamos serverTimestamp (horario do log do jogo) como discriminador: um
    // reenvio de rede do MESMO evento carrega o mesmo serverTimestamp (continua
    // deduplicado), enquanto uma entrega legitima nova tem um serverTimestamp
    // diferente. Cai para receivedAt se serverTimestamp nao vier, e para o
    // formato antigo (sem discriminador) se nenhum dos dois vier.
    const eventDiscriminator = payload.serverTimestamp ?? payload.receivedAt;
    const sourceReference = eventDiscriminator
      ? `mission:${payload.missionId}:${payload.accountName}:${eventDiscriminator}`
      : `mission:${payload.missionId}:${payload.accountName}`;

    const occurredAt = [payload.serverTimestamp, payload.receivedAt]
      .filter((value): value is string => Boolean(value))
      .map((value) => new Date(value))
      .find((value) => !Number.isNaN(value.getTime())) ?? new Date();
    try {
      await invitationsService.recordMissionActivity(gameAccount.userId, sourceReference, occurredAt);
    } catch (error) {
      // O rastreamento de convite e auxiliar e nunca pode derrubar o webhook
      // principal do Passe. O cron ainda pode detectar XP/Gold no mesmo dia.
      console.warn("invitation mission activity could not be recorded", { userId: gameAccount.userId, error });
    }

    try {
      const result = await battlePassService.grantQuestXpForCompletion(
        gameAccount.userId,
        sourceReference,
        xpAmount
      );

      if (result.duplicate) {
        return { applied: false, reason: "duplicate" };
      }

      if (result.grantedXp === 0) {
        // XP zerado por limite diario/total: nao e erro, mas tambem nao foi progresso.
        return { applied: false, reason: "blocked" };
      }

      return { applied: true, grantedXp: result.grantedXp };
    } catch (error) {
      // Casos esperados (Discord nao vinculado, Passe nao iniciado): tratamos como
      // "no-op 200" para nao fazer o watcher ficar reentregando eternamente. Erros
      // inesperados sobem e viram 500 (o watcher pode reentregar depois).
      if (error instanceof AppError) {
        if (error.code === "BATTLE_PASS_NOT_STARTED" || error.code === "DISCORD_NOT_LINKED") {
          return { applied: false, reason: "not_started" };
        }
      }
      throw error;
    }
  }
}

export const missionWebhookService = new MissionWebhookService();
