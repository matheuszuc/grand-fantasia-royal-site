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

import { z } from "zod";

// Payload publicado pelo watcher externo de missoes (processo separado que roda
// na VPS do jogo e monitora logs em tempo real). Ver docs/battle-pass-mission-webhook.md.
export const missionCompletedWebhookSchema = z.object({
  event: z.literal("mission_completed"),
  missionId: z.number().int().nonnegative(),
  playerId: z.number().int().nonnegative().optional(),
  characterName: z.string().min(1).max(64).optional(),
  accountName: z.string().min(1).max(32),
  level: z.number().int().nonnegative().optional(),
  familyId: z.number().int().nonnegative().optional(),
  // serverTimestamp e string livre (horario local do servidor do jogo, formato "YYYY/MM/DD HH:mm:ss")
  // e nao e usada para ordenacao/dedup. receivedAt e ISO gerado pelo watcher e pode
  // ser usado para auditoria. Ambos sao opcionais.
  serverTimestamp: z.string().max(64).optional(),
  receivedAt: z.string().max(64).optional()
});

export type MissionCompletedWebhookBody = z.infer<typeof missionCompletedWebhookSchema>;
