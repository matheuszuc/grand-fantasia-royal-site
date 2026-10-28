import { z } from "zod";

import { PRESTIGE_ID_SET } from "../game-delivery/prestige-catalog.js";
import { idempotencyKeySchema } from "../idempotency/idempotency.utils.js";

const optionalText = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).max(120).optional()
);
const optionalBoolean = z.preprocess(
  (value) => value === "true" ? true : value === "false" ? false : value,
  z.boolean().optional()
);
const optionalDate = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.coerce.date().optional()
);
const paginationFields = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(100).default(20)
};
const toolPaginationFields = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
};

export const adminUsersQuerySchema = z.object({
  ...paginationFields,
  search: optionalText,
  status: optionalText,
  role: z.enum(["USER", "ADMIN"]).optional(),
  emailVerified: optionalBoolean,
  discordLinked: optionalBoolean,
  gameLinked: optionalBoolean
}).strict();

export const adminOrdersQuerySchema = z.object({
  ...paginationFields,
  search: optionalText,
  status: optionalText,
  provider: optionalText,
  dateFrom: optionalDate,
  dateTo: optionalDate
}).strict();

export const adminGameDeliveriesQuerySchema = z.object({
  ...paginationFields,
  status: optionalText,
  type: optionalText,
  source: z.enum(["daily_login", "battle_pass", "reward_scale", "credit_purchase"]).optional(),
  itemId: z.coerce.number().int().positive().optional(),
  gameLogin: optionalText,
  dateFrom: optionalDate,
  dateTo: optionalDate
}).strict();

export const adminAuditLogsQuerySchema = z.object({
  ...paginationFields,
  action: optionalText,
  actor: optionalText,
  success: optionalBoolean,
  targetType: optionalText,
  dateFrom: optionalDate,
  dateTo: optionalDate
}).strict();

// Reset em massa da Escala de Recompensas. O confirmationCode e validado contra
// env.ADMIN_RESET_CONFIRMATION_CODE no controller (falha fechada em 403).
export const resetRewardScaleBodySchema = z
  .object({
    confirmationCode: z.string().min(1),
    confirmationText: z.string().trim().optional(),
    reason: z.string().trim().min(1).max(500).optional()
  })
  .strict();

// Reset individual da Escala de Recompensas: encerra o ciclo ativo de UM usuario e abre
// um novo preservando a sobra (carry-over), diferente do reset em massa (que zera tudo).
// O usuario e resolvido pelo login da conta do jogo (GameAccount.gameLogin no banco do
// site — sem tocar no GF). confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE.
export const resetRewardScaleUserBodySchema = z
  .object({
    userId: z.string().uuid().optional(),
    gameLogin: z.string().trim().min(1).max(60).optional(),
    confirmationCode: z.string().min(1),
    reason: z.string().trim().min(1).max(500).optional()
  })
  .strict()
  .refine((body) => Boolean(body.userId || body.gameLogin), {
    message: "Informe userId ou gameLogin.",
    path: ["userId"]
  });

export const activeRewardUsersQuerySchema = z
  .object({
    ...toolPaginationFields,
    search: optionalText,
    rank: optionalText,
    minPoints: z.coerce.number().int().min(0).optional(),
    maxPoints: z.coerce.number().int().min(0).optional(),
    pendingReward: optionalBoolean,
    sortBy: z
      .enum(["username", "email", "mid", "points", "currentRank", "pendingRewards", "updatedAt"])
      .default("updatedAt"),
    sortDirection: z.enum(["asc", "desc"]).default("desc")
  })
  .strict()
  .refine(
    (query) =>
      query.minPoints === undefined ||
      query.maxPoints === undefined ||
      query.minPoints <= query.maxPoints,
    {
      message: "minPoints deve ser menor ou igual a maxPoints.",
      path: ["minPoints"]
    }
  );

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

// Rotas de gestao de itens (preview no site) de um rank via API key (ferramenta
// externa, scope "reward_scale") — diferente de replaceTierItemsBodySchema acima,
// que e usado pela rota cookie-based (painel admin logado) e substitui a lista inteira.
// Aqui a ferramenta gerencia item a item (listar/criar-ou-atualizar/remover).
export const tierItemsQuerySchema = z
  .object({
    tierCode: z.string().trim().min(1).max(80)
  })
  .strict();

export const upsertTierItemBodySchema = z
  .object({
    confirmationCode: z.string().min(1),
    tierCode: z.string().trim().min(1).max(80),
    id: z.string().uuid().optional(),
    itemName: z.string().trim().min(1).max(120),
    itemDescription: z.string().trim().max(500).optional(),
    // gameItemId e String no schema Prisma (reward_tier_items.game_item_id).
    gameItemId: z.string().trim().min(1).max(80),
    quantity: z.number().int().positive().default(1),
    displayOrder: z.number().int().min(0).default(0)
  })
  .strict();

export const deleteTierItemBodySchema = z
  .object({
    confirmationCode: z.string().min(1),
    tierCode: z.string().trim().min(1).max(80),
    id: z.string().uuid()
  })
  .strict();

const rewardRankKeySchema = z.enum([
  "rank_1",
  "rank_2",
  "rank_3",
  "rank_4",
  "rank_5",
  "rank_6",
  "rank_7"
]);
const rewardTierModeSchema = z.enum(["SINGLE", "CHOICE"]);
const rewardOptionKeySchema = z.preprocess(
  (value) => typeof value === "string" ? value.trim().toUpperCase() : value,
  z.enum(["A", "B"])
);

const rewardTierOptionInputSchema = z
  .object({
    optionKey: rewardOptionKeySchema,
    label: z.string().trim().min(1).max(80),
    boxItemId: z.number().int().positive(),
    active: z.boolean(),
    order: z.number().int().positive().optional()
  })
  .strict();

const rewardTierOptionsConfigInputSchema = z
  .object({
    rankKey: rewardRankKeySchema,
    mode: rewardTierModeSchema,
    options: z.array(rewardTierOptionInputSchema).min(1).max(2)
  })
  .strict()
  .superRefine((tier, ctx) => {
    const optionKeys = new Set<string>();
    let activeCount = 0;

    for (const [index, option] of tier.options.entries()) {
      if (optionKeys.has(option.optionKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["options", index, "optionKey"],
          message: "optionKey duplicado no rank."
        });
      }

      optionKeys.add(option.optionKey);
      if (option.active) {
        activeCount += 1;
      }
    }

    if (tier.mode === "SINGLE") {
      if (tier.options.length !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Rank SINGLE deve possuir exatamente uma opcao."
        });
      }
      if (activeCount !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Rank SINGLE deve possuir exatamente uma opcao ativa."
        });
      }
      if (tier.options[0]?.optionKey !== "A") {
        ctx.addIssue({
          code: "custom",
          path: ["options", 0, "optionKey"],
          message: "Rank SINGLE deve usar optionKey A."
        });
      }
    }

    if (tier.mode === "CHOICE") {
      if (tier.options.length !== 2) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Rank CHOICE deve possuir exatamente duas opcoes."
        });
      }
      if (!optionKeys.has("A") || !optionKeys.has("B")) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Rank CHOICE deve possuir as opcoes A e B."
        });
      }
    }
  });

export const replaceRewardScaleConfigBodySchema = z
  .object({
    confirmationCode: z.string().min(1),
    tiers: z.array(rewardTierOptionsConfigInputSchema).min(1).max(7)
  })
  .strict()
  .superRefine((body, ctx) => {
    const rankKeys = new Set<string>();

    for (const [index, tier] of body.tiers.entries()) {
      if (rankKeys.has(tier.rankKey)) {
        ctx.addIssue({
          code: "custom",
          path: ["tiers", index, "rankKey"],
          message: "rankKey duplicado na configuracao."
        });
      }

      rankKeys.add(tier.rankKey);
    }
  });

// --- API keys admin ---

// Escopos validos de uma API key. "*" = acesso a todas as rotas da ferramenta.
// reward_scale: acoes da Escala de Recompensas (POST /admin/rewards/*).
// ranking_reset: fecha a season e reinicia o baseline do Ranking Royal.
// revenue_dashboard: leitura do faturamento mensal (GET /admin/dashboard/revenue).
// battle_pass: leitura e edicao do catalogo mensal do Passe de Batalha.
// game_delivery: acoes manuais de entrega no jogo (POST /admin/game/credit-ap e
// /admin/game/send-item), escrita no gf_ms/gf_ls.
// security_audit: leitura do relatorio diario de seguranca interpretado
// (GET /admin/security/daily-report), agregando a tabela security_events.
// game_prestige: ajuste de pontos de fama/prestigio de um personagem
// (POST /admin/game/adjust-prestige, escrita no gf_gs) e leitura do catalogo de
// tipos (GET /admin/game/prestige-types).
// game_moderation: moderacao de contas do jogo (POST /admin/game/ban), escrita no
// gf_ms.tb_user (byauthority) para banir/desbanir.
// discord_link: consulta e desvinculo do Discord de um usuario do site
// (GET /admin/users/discord-link, POST /admin/users/discord-link/unlink) — resolve o
// usuario pelo mesmo email/login usado nas demais telas admin, reutiliza a logica de
// desconexao do fluxo self-service (DiscordIntegrationService.disconnect).
// payments_reconcile: reconciliacao ADMINISTRATIVA de pagamentos Woovi cujo webhook
// nao chegou (POST /admin/orders/:orderNumber/reconcile e /reconcile-manual-delivery,
// GET .../manual-credit-candidates). Escrita financeira: nunca reutilizar orders_read.
// wiki_read: leitura do catalogo de itens da Wiki (GET /api/codex/items*) enquanto
// WIKI_PUBLIC_ENABLED=false. Escopo dedicado: antes QUALQUER key ativa de admin,
// inclusive uma emitida so para invitations_read, lia o catalogo inteiro.
// password_reset: redefinicao administrativa da senha de um jogador (site + GF DB)
// pela Life Admin Tool (POST /internal/life-admin/users/reset-password).
export const adminApiKeyScopeSchema = z.enum([
  "reward_scale",
  "ranking_reset",
  "revenue_dashboard",
  "battle_pass",
  "game_delivery",
  "security_audit",
  "game_prestige",
  "game_moderation",
  "discord_link",
  "orders_read",
  "payments_reconcile",
  "invitations_read",
  "wiki_read",
  "password_reset",
  "*"
]);

export const heldPaymentParamsSchema = z.object({ paymentId: z.uuid() }).strict();
export const releaseHeldPaymentBodySchema = z.object({ confirmationCode: z.string().min(1) }).strict();

export const ADMIN_AP_AMOUNT_MAX = 10_000_000;
export const ADMIN_AP_HIGH_VALUE_THRESHOLD = 1_000_000;
export const ADMIN_ITEM_QUANTITY_MAX = 1_000;
export const ADMIN_ITEM_HIGH_VALUE_THRESHOLD = 100;

// Recarga manual de AP numa conta do jogo (POST /admin/game/credit-ap). accountName =
// mid em gf_ms.tb_user. confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE.
export const creditApBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    apAmount: z.number().int().positive().max(ADMIN_AP_AMOUNT_MAX),
    confirmationCode: z.string().min(1),
    highValueConfirmationCode: z.string().min(1).optional(),
    idempotencyKey: idempotencyKeySchema.optional()
  })
  .strict()
  .superRefine((body, context) => {
    if (body.apAmount > ADMIN_AP_HIGH_VALUE_THRESHOLD && !body.highValueConfirmationCode) {
      context.addIssue({
        code: "custom",
        path: ["highValueConfirmationCode"],
        message: "Codigo adicional obrigatorio para recarga de alto valor."
      });
    }
  });

// Envio manual de item via Itemmall (POST /admin/game/send-item). Sem allowlist de item:
// itemId pode ser qualquer inteiro positivo. confirmationCode: mesma protecao acima.
export const sendItemBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    itemId: z.number().int().positive(),
    quantity: z.number().int().positive().max(ADMIN_ITEM_QUANTITY_MAX),
    confirmationCode: z.string().min(1),
    highValueConfirmationCode: z.string().min(1).optional(),
    idempotencyKey: idempotencyKeySchema.optional()
  })
  .strict()
  .superRefine((body, context) => {
    if (body.quantity > ADMIN_ITEM_HIGH_VALUE_THRESHOLD && !body.highValueConfirmationCode) {
      context.addIssue({
        code: "custom",
        path: ["highValueConfirmationCode"],
        message: "Codigo adicional obrigatorio para envio de alto valor."
      });
    }
  });

export const adminGameReconciliationParamsSchema = z.object({ id: z.uuid() }).strict();
export const adminGameReconciliationBodySchema = z.object({
  decision: z.enum(["confirmed", "not_applied"]),
  confirmationCode: z.string().min(1)
}).strict();

// Ajuste manual de pontos de fama/prestigio de um personagem (POST /admin/game/adjust-prestige).
// characterName = given_name em gf_gs.player_characters (personagem, nao a conta). prestigeId
// validado contra a whitelist do catalogo (PRESTIGE_ID_SET): rejeita qualquer id fora da lista
// conhecida (anti-typo/lixo na tabela prestige). amount inteiro, positivo ou negativo (soma ao
// exp atual); o resultado nunca fica negativo (piso em 0 aplicado no service). Bound de
// +/- 1 bilhao: guarda anti-typo e evita estouro do int4 do jogo. confirmationCode validado
// contra ADMIN_RESET_CONFIRMATION_CODE dentro do bloco auditado (codigo invalido tambem gera
// audit success:false).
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
    confirmationCode: z.string().min(1),
    idempotencyKey: idempotencyKeySchema.optional()
  })
  .strict();

// Ban/unban de uma conta do jogo (POST /admin/game/ban). accountName = mid em gf_ms.tb_user.
// action "ban" grava byauthority = 255; "unban" grava 0. O controller devolve 404 se a conta
// nao existir e 409 se for uma conta GM (byauthority = 5) no caso de ban — bloqueio absoluto,
// sem override. confirmationCode validado contra ADMIN_RESET_CONFIRMATION_CODE dentro do
// bloco auditado (codigo invalido tambem gera audit success:false).
export const banAccountBodySchema = z
  .object({
    accountName: z.string().trim().min(1).max(60),
    action: z.enum(["ban", "unban"]),
    confirmationCode: z.string().min(1)
  })
  .strict();

// Consulta do vinculo Discord de um usuario do site (GET /admin/users/discord-link).
// email = mesmo identificador usado na busca de usuarios do painel admin
// (User.email, normalizado internamente via usersService.findByEmail).
export const adminUserDiscordLinkQuerySchema = z
  .object({
    email: z.string().trim().min(1).max(255).email()
  })
  .strict();

// Desvinculo administrativo do Discord de um usuario do site
// (POST /admin/users/discord-link/unlink). Sem confirmationCode: decisao explicita —
// acao considerada de baixo risco o suficiente para nao exigir o codigo de confirmacao
// usado em ban/ajustes de fama.
export const adminUnlinkDiscordBodySchema = z
  .object({
    email: z.string().trim().min(1).max(255).email()
  })
  .strict();

// Criacao de API key. Emitida por um admin da allowlist para um userId (dono da key).
// "*" ainda e aceito pelo parser so para que o servico responda com o erro explicito
// API_KEY_WILDCARD_SCOPE_FORBIDDEN. `scope` (um so) continua aceito por compatibilidade
// com clientes antigos; envie `scopes` OU `scope`, nunca os dois.
// "*" segue no enum (keys antigas ainda o carregam), mas nunca e aceito na emissao.
const issuableApiKeyScopeSchema = adminApiKeyScopeSchema.exclude(["*"]);

export const createApiKeyBodySchema = z
  .object({
    userId: z.string().uuid(),
    label: z.string().trim().min(1).max(120),
    scopes: z.array(issuableApiKeyScopeSchema).min(1).max(issuableApiKeyScopeSchema.options.length).optional(),
    scope: issuableApiKeyScopeSchema.optional(),
    expiresInDays: z.number().int().min(1).max(365).optional()
  })
  .strict()
  .refine((body) => (body.scopes === undefined) !== (body.scope === undefined), {
    message: "Informe scopes (lista) ou scope, exatamente um dos dois."
  })
  .transform(({ scope, scopes, ...rest }) => ({ ...rest, scopes: scopes ?? [scope!] }));

export const apiKeyIdParamsSchema = z.object({
  id: z.string().uuid()
});

export const renewApiKeyBodySchema = z
  .object({ expiresInDays: z.number().int().min(1).max(365).optional() })
  .strict();

export type ResetRewardScaleBody = z.infer<typeof resetRewardScaleBodySchema>;
export type ResetRewardScaleUserBody = z.infer<typeof resetRewardScaleUserBodySchema>;
export type ActiveRewardUsersQuery = z.infer<typeof activeRewardUsersQuerySchema>;
export type GrantRewardTierBody = z.infer<typeof grantRewardTierBodySchema>;
export type SetRewardProgressBody = z.infer<typeof setRewardProgressBodySchema>;
export type UpdateTierBoxBody = z.infer<typeof updateTierBoxBodySchema>;
export type ReplaceTierItemsBody = z.infer<typeof replaceTierItemsBodySchema>;
export type ReplaceRewardScaleConfigBody = z.infer<typeof replaceRewardScaleConfigBodySchema>;
export type AdjustPrestigeBody = z.infer<typeof adjustPrestigeBodySchema>;
export type BanAccountBody = z.infer<typeof banAccountBodySchema>;
export type CreateApiKeyBody = z.infer<typeof createApiKeyBodySchema>;
export type AdminUserDiscordLinkQuery = z.infer<typeof adminUserDiscordLinkQuerySchema>;
export type AdminUnlinkDiscordBody = z.infer<typeof adminUnlinkDiscordBodySchema>;
export type TierItemsQuery = z.infer<typeof tierItemsQuerySchema>;
export type UpsertTierItemBody = z.infer<typeof upsertTierItemBodySchema>;
export type DeleteTierItemBody = z.infer<typeof deleteTierItemBodySchema>;

// Reconciliacao administrativa de pedidos Woovi (scope payments_reconcile).
export const MANUAL_DELIVERY_ACKNOWLEDGEMENT = "AP_ALREADY_CREDITED_MANUALLY" as const;
const wooviTransactionIdSchema = z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/);

export const reconcileOrderParamsSchema = z
  .object({ orderNumber: z.string().trim().min(1).max(64).regex(/^[A-Z0-9-]+$/) })
  .strict();

export const reconcileOrderBodySchema = z
  .object({
    // transactionID visto no painel/API da Woovi; precisa bater com a consulta ao vivo.
    expectedTransactionId: wooviTransactionIdSchema,
    confirmationCode: z.string().min(1),
    highValueConfirmationCode: z.string().min(1).optional(),
    // Auditorias ADMIN_GAME_CREDIT_AP compativeis que o operador declara NAO se referirem
    // a este pedido. Sem isso, a reconciliacao normal recusa (evita AP em dobro).
    acknowledgedManualCreditAuditIds: z.array(z.uuid()).max(20).optional()
  })
  .strict();

export const reconcileManualDeliveryBodySchema = z
  .object({
    expectedTransactionId: wooviTransactionIdSchema,
    manualCreditAuditId: z.uuid(),
    // Confirmacao forte: repetir o pedido e declarar a entrega manual, alem dos dois codigos.
    confirmOrderNumber: z.string().trim().min(1).max(64),
    acknowledgement: z.literal(MANUAL_DELIVERY_ACKNOWLEDGEMENT),
    confirmationCode: z.string().min(1),
    highValueConfirmationCode: z.string().min(1)
  })
  .strict();

// Payload da Life Admin Tool (renderer/password-reset-helpers.js): gameLogin, newPassword,
// confirmationCode e reason. confirmPassword e opcional (a ferramenta confere localmente);
// se enviado, precisa coincidir. newPassword e validado pela password-policy no controller.
export const lifeAdminPasswordResetBodySchema = z
  .object({
    gameLogin: z.string().trim().min(1).max(60),
    newPassword: z.string().max(200),
    confirmPassword: z.string().max(200).optional(),
    confirmationCode: z.string().min(1).max(200),
    reason: z.string().trim().max(160).optional()
  })
  .strict();
