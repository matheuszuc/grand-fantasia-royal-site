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
