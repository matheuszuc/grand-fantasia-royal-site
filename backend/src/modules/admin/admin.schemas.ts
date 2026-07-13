import { z } from "zod";

import { PRESTIGE_ID_SET } from "../game-delivery/prestige-catalog.js";

// Reset em massa da Escala de Recompensas. O confirmationCode e validado contra
// env.ADMIN_RESET_CONFIRMATION_CODE no controller (falha fechada em 403).
export const resetRewardScaleBodySchema = z
  .object({
    confirmationCode: z.string().min(1)
  })
  .strict();

// Reset individual da Escala de Recompensas: encerra o ciclo ativo de UM usuario e abre
// um novo preservando a sobra (carry-over), diferente do reset em massa (que zera tudo).
// O usuario e resolvido pelo login da conta do jogo (GameAccount.gameLogin no banco do
// site — sem tocar no GF). confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE.
export const resetRewardScaleUserBodySchema = z
  .object({
    gameLogin: z.string().trim().min(1).max(60),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Concessao manual (RECONCILIACAO) de um rank da Escala de Recompensas para UM usuario.
// Acao unica: marca o tier como JA RESGATADO (cria claim + rewardDelivery marcados como
// entregues manualmente) SEM disparar entrega real no jogo — usada quando o admin ja
// entregou os itens por fora (credit-ap/send-item) e precisa apenas alinhar o estado do
// site, sem duplicar a entrega. NAO mexe no accumulatedUp (isso e responsabilidade do
// set-progress). Usuario resolvido por GameAccount.gameLogin (banco do site). tierCode
// resolvido em reward_tiers (isActive). confirmationCode validado contra
// ADMIN_RESET_CONFIRMATION_CODE no controller (falha fechada em 403).
export const grantRewardTierBodySchema = z
  .object({
    gameLogin: z.string().trim().min(1).max(60),
    tierCode: z.string().trim().min(1).max(80),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Ajuste manual do total de progresso (UP) da escala: SOMA amount ao accumulatedUp do ciclo
// ATIVO (aditivo — amount pode ser negativo), com piso em 0 (nunca fica negativo). Usado
// para reconciliar o progresso do site com recargas feitas fora do fluxo automatico (ex.:
// creditadas direto no jogo). Usuario resolvido por GameAccount.gameLogin (banco do site).
// bound +/- 1.000.000: guarda anti-typo (a escala topa em 30k; o CHECK do banco so exige
// accumulatedUp >= 0, garantido pelo piso no service). confirmationCode validado contra
// ADMIN_RESET_CONFIRMATION_CODE no controller.
export const setRewardProgressBodySchema = z
  .object({
    gameLogin: z.string().trim().min(1).max(60),
    amount: z.number().int().min(-1_000_000).max(1_000_000),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Atualizacao do box_game_item_id de um rank. boxGameItemId deve ser inteiro positivo.
// confirmationCode: mesma protecao do reset em massa (validado contra
// ADMIN_RESET_CONFIRMATION_CODE no controller, falha fechada em 403).
export const updateTierBoxBodySchema = z
  .object({
    confirmationCode: z.string().min(1),
    tierCode: z.string().trim().min(1).max(80),
    boxGameItemId: z.number().int().positive()
  })
  .strict();

const rewardTierItemInputSchema = z
  .object({
    itemName: z.string().trim().min(1).max(120),
    itemDescription: z.string().trim().max(500).optional(),
    // gameItemId e String no schema Prisma (reward_tier_items.game_item_id).
    gameItemId: z.string().trim().min(1).max(80),
    quantity: z.number().int().positive().default(1),
    displayOrder: z.number().int().min(0)
  })
  .strict();

// Substituicao completa dos itens da caixa de um rank (DELETE + INSERT).
// confirmationCode: mesma protecao do reset em massa (validado contra
// ADMIN_RESET_CONFIRMATION_CODE no controller, falha fechada em 403).
export const replaceTierItemsBodySchema = z
  .object({
    confirmationCode: z.string().min(1),
    tierCode: z.string().trim().min(1).max(80),
    items: z.array(rewardTierItemInputSchema).min(1).max(50)
  })
  .strict();

// --- API keys admin ---

// Escopos validos de uma API key. "*" = acesso a todas as rotas da ferramenta.
// ranking_snapshot: dispara o fechamento mensal do ranking (POST /admin/ranking/snapshot).
// game_inventory: leitura do inventario do jogo (GET /admin/game/inventory e
// /admin/game/item-holdings), consultas ao gf_gs.
// game_economy: leitura da economia do jogo (GET /admin/game/gold-ranking), gf_gs.
// revenue_dashboard: leitura do faturamento mensal (GET /admin/dashboard/revenue).
// game_delivery: acoes manuais de entrega no jogo (POST /admin/game/credit-ap e
// /admin/game/send-item), escrita no gf_ms/gf_ls.
// security_audit: leitura do relatorio diario de seguranca interpretado
// (GET /admin/security/daily-report), agregando a tabela security_events.
// game_prestige: ajuste de pontos de fama/prestigio de um personagem
// (POST /admin/game/adjust-prestige, escrita no gf_gs) e leitura do catalogo de
// tipos (GET /admin/game/prestige-types).
// game_moderation: moderacao de contas do jogo (POST /admin/game/ban e
// /admin/game/change-password), escrita no gf_ms.tb_user — byauthority para banir/desbanir
// e password/pwd para trocar a senha.
export const adminApiKeyScopeSchema = z.enum([
  "reward_scale",
  "user_management",
  "ranking_snapshot",
  "game_inventory",
  "game_economy",
  "revenue_dashboard",
  "game_delivery",
  "security_audit",
  "game_prestige",
  "game_moderation",
  "*"
]);

// Recarga manual de AP numa conta do jogo (POST /admin/game/credit-ap). accountName =
// mid em gf_ms.tb_user. confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE.
export const creditApBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    apAmount: z.number().int().positive(),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Envio manual de item via Itemmall (POST /admin/game/send-item). Sem allowlist de item:
// itemId pode ser qualquer inteiro positivo. confirmationCode: mesma protecao acima.
export const sendItemBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    itemId: z.number().int().positive(),
    quantity: z.number().int().positive(),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Ajuste manual de pontos de fama/prestigio de um personagem (POST /admin/game/adjust-prestige).
// characterName = given_name em gf_gs.player_characters (personagem, nao a conta). prestigeId
// validado contra a whitelist do catalogo (PRESTIGE_ID_SET): rejeita qualquer id fora da lista
// conhecida (anti-typo). amount inteiro, positivo ou negativo (soma ao exp atual); o resultado
// nunca fica negativo (piso em 0 aplicado no service). Bound de +/- 1 bilhao: guarda anti-typo
// e evita estouro do int4 do jogo. confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE
// dentro do bloco auditado (codigo invalido tambem gera audit success:false).
export const adjustPrestigeBodySchema = z
  .object({
    characterName: z.string().trim().min(1).max(60),
    prestigeId: z
      .number()
      .int()
      .refine((value) => PRESTIGE_ID_SET.has(value), {
        message: "prestigeId invalido (fora da lista de tipos conhecidos)."
      }),
    amount: z.number().int().min(-1_000_000_000).max(1_000_000_000),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Ban/unban de uma conta do jogo (POST /admin/game/ban). accountName = mid em gf_ms.tb_user.
// action "ban" grava byauthority = 255; "unban" grava 0. O controller devolve 404 se a conta
// nao existir e 409 se for uma conta GM (byauthority = 5) no caso de ban. confirmationCode
// validado contra ADMIN_RESET_CONFIRMATION_CODE dentro do bloco auditado (codigo invalido
// tambem gera audit success:false).
export const banAccountBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    action: z.enum(["ban", "unban"]),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Troca de senha de uma conta do jogo (POST /admin/game/change-password). accountName = mid
// em gf_ms.tb_user. newPassword segue a regra do GF: apenas a-z0-9, de 10 a 20 caracteres. O
// hash MD5 e calculado no controller e gravado em tb_user.password e tb_user.pwd (os dois
// campos que o jogo usa). confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE
// dentro do bloco auditado (codigo invalido tambem gera audit success:false). A senha em
// texto puro e o hash nunca sao logados nem retornados.
export const changePasswordBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    newPassword: z
      .string()
      .min(10, "A senha deve ter no minimo 10 caracteres.")
      .max(20, "A senha deve ter no maximo 20 caracteres.")
      .regex(/^[a-z0-9]+$/, "A senha deve usar apenas letras minusculas e numeros."),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Criacao de API key. Emitida por um admin da allowlist para um userId (dono da key).
export const createApiKeyBodySchema = z
  .object({
    userId: z.string().uuid(),
    label: z.string().trim().min(1).max(120),
    scope: adminApiKeyScopeSchema
  })
  .strict();

export const apiKeyIdParamsSchema = z.object({
  id: z.string().uuid()
});

export type ResetRewardScaleBody = z.infer<typeof resetRewardScaleBodySchema>;
export type ResetRewardScaleUserBody = z.infer<typeof resetRewardScaleUserBodySchema>;
export type GrantRewardTierBody = z.infer<typeof grantRewardTierBodySchema>;
export type SetRewardProgressBody = z.infer<typeof setRewardProgressBodySchema>;
export type UpdateTierBoxBody = z.infer<typeof updateTierBoxBodySchema>;
export type ReplaceTierItemsBody = z.infer<typeof replaceTierItemsBodySchema>;
export type AdjustPrestigeBody = z.infer<typeof adjustPrestigeBodySchema>;
export type BanAccountBody = z.infer<typeof banAccountBodySchema>;
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;
export type CreateApiKeyBody = z.infer<typeof createApiKeyBodySchema>;
