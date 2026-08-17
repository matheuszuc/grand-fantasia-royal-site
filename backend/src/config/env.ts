import { config } from "dotenv";
import { accessSync, constants as fsConstants } from "node:fs";
import { z } from "zod";

config();

const booleanStringSchema = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("production"),
  HOST: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(3333),
  EXTERNAL_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  FRONTEND_URL: z.string().url().default("http://localhost:5173"),
  CORS_ORIGIN: z.string().default(""),
  APP_PUBLIC_URL: z.string().url().default("http://localhost:5173"),
  SESSION_COOKIE_NAME: z.string().min(1).default("site_universe_session"),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),
  DISCORD_CLIENT_ID: z.string().min(1).optional(),
  DISCORD_CLIENT_SECRET: z.string().min(1).optional(),
  DISCORD_REDIRECT_URI: z.string().url().optional(),
  COOKIE_SAME_SITE: z.enum(["lax", "none"]).default("lax"),
  EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().min(1).default("Grand Fantasia Royal <noreply@grandfantasiaroyal.com>"),
  EMAIL_VERIFICATION_TOKEN_TTL_HOURS: z.coerce.number().int().positive().default(24),
  EMAIL_VERIFICATION_EXPIRES_MINUTES: z.coerce.number().int().positive().default(30),
  EMAIL_VERIFICATION_CODE_LENGTH: z.coerce.number().int().min(6).max(8).default(6),
  EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),
  EMAIL_VERIFICATION_MAX_PER_HOUR: z.coerce.number().int().positive().default(5),
  EMAIL_REQUIRE_VERIFIED: booleanStringSchema.default(true),
  PASSWORD_RESET_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_GLOBAL_WINDOW: z.string().min(1).default("1 minute"),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  LOGIN_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  LOGIN_ACCOUNT_LOCK_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_ACCOUNT_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  REGISTER_RATE_LIMIT_WINDOW: z.string().min(1).default("10 minutes"),
  PASSWORD_RESET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  PASSWORD_RESET_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  PAYMENT_CREATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  PAYMENT_CREATION_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  EMAIL_VERIFICATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  EMAIL_VERIFICATION_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  RANKING_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  RANKING_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  CODEX_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  CODEX_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  RECAPTCHA_ENABLED: booleanStringSchema.default(false),
  RECAPTCHA_SECRET_KEY: z.string().optional(),
  // reCAPTCHA v3 devolve um "score" entre 0 e 1. Requisicoes com score abaixo
  // deste limite sao rejeitadas (RECAPTCHA_FAILED). Tokens v2 (sem score) nao
  // sao afetados por esta verificacao.
  RECAPTCHA_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.5),
  // Fallback por e-mail para score na faixa intermediaria (Fase 2). Score abaixo
  // de HARD_BLOCK e bloqueio direto; entre HARD_BLOCK e MIN_SCORE dispara o
  // fallback (codigo de 6 digitos por e-mail); >= MIN_SCORE passa direto.
  RECAPTCHA_HARD_BLOCK_SCORE: z.coerce.number().min(0).max(1).default(0.1),
  RECAPTCHA_FALLBACK_TTL_MINUTES: z.coerce.number().int().positive().default(10),
  RECAPTCHA_FALLBACK_MAX_PER_HOUR: z.coerce.number().int().positive().default(3),
  RECAPTCHA_FALLBACK_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  SINGLE_ACTIVE_SESSION: booleanStringSchema.default(false),
  GF_DB_HOST: z.string().optional(),
  GF_DB_PORT: z.coerce.number().int().positive().default(5432),
  GF_DB_USER: z.string().optional(),
  GF_DB_PASSWORD: z.string().optional(),
  GF_DB_NAME: z.string().min(1).default("gf_ms"),
  GF_ACCOUNT_DB_NAME: z.string().min(1).default("gf_ls"),
  // Banco do servidor de jogo (game server) onde fica battlefield_career, lido
  // pelo Hall da Fama (GET /api/ranking/mvp). Somente leitura.
  GF_STATS_DB_NAME: z.string().min(1).default("gf_gs"),
  GF_DB_SSL: booleanStringSchema,
  // Contas de staff/GM a excluir dos rankings agregados (gold, item-holdings), alem das
  // marcadas com byauthority = 5 no gf_ms. CSV de account_names. Existe porque nem toda
  // conta com poder de GM tem a flag tecnica marcada no banco do jogo.
  STAFF_EXCLUDED_ACCOUNTS: z.string().default(""),
  GAME_DELIVERY_ENABLED: booleanStringSchema.default(false),
  GAME_DELIVERY_LEASE_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  BATTLE_PASS_QUEST_SYNC_ENABLED: booleanStringSchema.default(false),
  BATTLE_PASS_ELIGIBLE_QUEST_IDS: z.string().default(""),
  BATTLE_PASS_XP_PER_LEVEL: z.coerce.number().int().positive().default(100),
  BATTLE_PASS_MAX_LEVEL: z.coerce.number().int().positive().default(25),
  BATTLE_PASS_SITE_VISIT_XP: z.coerce.number().int().positive().default(1),
  // Controla somente novas compras/visibilidade da trilha Premium. Entitlements
  // ACTIVE continuam visiveis e resgataveis mesmo quando a venda esta desligada.
  BATTLE_PASS_PREMIUM_ENABLED: booleanStringSchema.default(true),
  // Segredo compartilhado com o watcher externo de missoes (processo separado que roda
  // na VPS do jogo e faz POST em /api/battle-pass/mission-completed). Comparado com
  // timing-safe equal contra o header Authorization: Bearer <secret>. Em dev pode ficar
  // ausente (endpoint responde 503 SERVICE_UNAVAILABLE); em prod e obrigatorio.
  BATTLE_PASS_WEBHOOK_SECRET: z.string().min(16).optional(),
  DISCORD_CONTENT_WEBHOOK_SECRET: z.string().min(16).optional(),
  // Cron de vitorias de Arena: intervalo entre execucoes. Expressao node-cron.
  // Padrao a cada 10 minutos. Se vazio, o cron nao e registrado.
  BATTLE_PASS_ARENA_CRON_EXPRESSION: z.string().default("*/10 * * * *"),
  // Vitorias necessarias por bloco de progresso do Passe (repetivel dentro do mes).
  BATTLE_PASS_ARENA_WINS_PER_BLOCK: z.coerce.number().int().positive().default(5),
  INVITATION_ACTIVITY_CRON_EXPRESSION: z.string().default("5 0 * * *"),
  GAME_ACCOUNT_CREATION_ENABLED: booleanStringSchema.default(true),
  PENDING_GAME_ACCOUNT_ENCRYPTION_KEY: z.string().min(43).optional(),
  // Habilita o simulador de pagamento (POST /dev/payments/simulate-approved).
  // PROIBIDO em producao: o bloco de boot abaixo derruba o startup se isto for
  // true quando NODE_ENV=production. So tem efeito junto com NODE_ENV=development.
  ALLOW_PAYMENT_SIMULATOR: booleanStringSchema.default(false),
  // Inter Pix e o unico provider de pagamento ativo.
  INTER_CLIENT_ID: z.string().min(1).optional(),
  INTER_CLIENT_SECRET: z.string().min(1).optional(),
  INTER_CERT_PATH: z.string().min(1).optional(),
  INTER_KEY_PATH: z.string().min(1).optional(),
  INTER_PIX_KEY: z.string().min(1).optional(),
  INTER_BASE_URL: z.string().url().default("https://cdpj-sandbox.partners.uatinter.co"),
  INTER_TOKEN_URL: z.string().url().default("https://cdpj.partners.bancointer.com.br/oauth/v2/token"),
  INTER_WEBHOOK_URL: z.string().url().optional(),
  INTER_WEBHOOK_SECRET: z.string().min(16).optional(),
  INTER_PIX_EXPIRATION_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
  INTER_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  INTER_SCOPES: z.string().min(1).default("cob.write cob.read pix.read webhook.write webhook.read"),
  // Liga/desliga a Escala de Recompensas inteira (menu, rotas do frontend e endpoints
  // publicos ficam indisponiveis quando false). Usado para manter a feature totalmente
  // fora do beta (ainda nao existe no lancamento beta, so no lancamento oficial) sem
  // remover dados de reward_tiers/reward_tier_items - basta voltar para true (ou remover
  // a variavel, ja que o default e true) quando o lancamento oficial acontecer, sem
  // deploy de codigo. Independente de REWARD_SCALE_VISIBLE_TIERS_LIMIT: esta flag decide
  // SE a Escala existe; aquela decide QUANTOS ranks aparecem quando ela existe.
  REWARD_SCALE_ENABLED: booleanStringSchema.default(true),
  // Quantidade de ranks da Escala de Recompensas exibidos ao jogador (GET tiers publico
  // e progresso do usuario), ordenados por display_order. Usado para lancar em beta so
  // com os primeiros ranks (ex: 3) sem remover/alterar os ranks 4-6 no banco - basta subir
  // este valor para 6 (ou o total de ranks) quando o lancamento oficial acontecer, sem
  // deploy de codigo. Sem a variavel definida, fallback seguro = 6 (todos os ranks),
  // mantendo compatibilidade com ambientes que nunca configurarem isto.
  REWARD_SCALE_VISIBLE_TIERS_LIMIT: z.coerce.number().int().positive().default(6),
  // Codigo de confirmacao exigido no body do reset em massa da Escala de Recompensas
  // (POST /admin/rewards/reset). Operacao IRREVERSIVEL: encerra todos os ciclos ativos
  // e zera o progresso de todos os usuarios. Opcional em dev; obrigatorio em producao
  // (validado no bloco isProduction). Sem este valor, o endpoint falha fechado (403).
  ADMIN_RESET_CONFIRMATION_CODE: z.string().optional(),
  // Lista (CSV) de userIds autorizados a EMITIR/revogar API keys admin
  // (POST/GET /admin/api-keys). Vazio = ninguem pode emitir. Nao confundir com
  // quem USA a key: qualquer key valida com escopo compativel autentica nas rotas
  // da ferramenta; so a emissao e restrita a esta allowlist.
  ADMIN_API_KEY_ISSUER_USER_IDS: z
    .string()
    .optional()
    .transform((value) =>
      value
        ? value
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
        : []
    ),
  // Rate limit das rotas admin de ESCRITA (reset/tiers-box/tiers-items). Chave por IP +
  // apiKeyId (ou "cookie" quando via sessao). Alem do rate limit global.
  ADMIN_WRITE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  ADMIN_WRITE_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  // Rate limit das rotas admin de LEITURA (consulta ao inventario do jogo via
  // ferramenta externa). Mais permissivo que o de escrita. Chave por IP + apiKeyId.
  ADMIN_READ_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  ADMIN_READ_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  // Limiares do relatorio diario de seguranca (GET /admin/security/daily-report). Definem
  // quando um IP/conta e destacado como suspeito. Somente heuristica de leitura: nao
  // bloqueiam ninguem, apenas sinalizam no relatorio para inspecao manual.
  // >= N falhas de login (LOGIN_FAILED) do mesmo ip_hash no dia -> "possivel bot/forca bruta".
  SECURITY_REPORT_IP_FAILURE_THRESHOLD: z.coerce.number().int().positive().default(5),
  // >= N falhas de login na mesma conta (userId) no dia -> "ataque direcionado a conta".
  SECURITY_REPORT_ACCOUNT_FAILURE_THRESHOLD: z.coerce.number().int().positive().default(3),
  // >= N rejeicoes de reCAPTCHA do mesmo ip_hash no dia -> "trafego automatizado".
  SECURITY_REPORT_RECAPTCHA_IP_THRESHOLD: z.coerce.number().int().positive().default(10),
  CITEM_PATH: z.string().optional(),
  CITEM_MALL_PATH: z.string().optional(),
  TITEM_PATH: z.string().optional(),
  TITEM_MALL_PATH: z.string().optional(),
  ITEM_ICONS_PATH: z.string().optional()
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error("Invalid environment configuration", z.treeifyError(parsedEnv.error));
  process.exit(1);
}

export const env = parsedEnv.data;
export const isDevelopment = env.NODE_ENV === "development";
export const isProduction = env.NODE_ENV === "production";

// Gate unico do simulador de pagamento. Exige ambiente de desenvolvimento E a flag
// dedicada. Em producao e sempre false (o boot abaixo proibe a flag em prod).
export const isPaymentSimulatorEnabled = isDevelopment && env.ALLOW_PAYMENT_SIMULATOR;
export const serverHost = env.HOST ?? (isDevelopment ? "127.0.0.1" : "0.0.0.0");

// Em producao, configuracao insegura/incompleta deve impedir o boot. Evita rodar
// com pagamento mock/sandbox, e-mail mock, reCAPTCHA desligado por engano, CORS
// apontando para localhost ou segredos ausentes. NAO afeta desenvolvimento local
// (todo este bloco so roda quando NODE_ENV=production).
if (isProduction) {
  const productionErrors: string[] = [];
  const usesLocalhost = (value: string) => /localhost|127\.0\.0\.1/i.test(value);

  // O simulador de pagamento NUNCA pode estar ligado em producao.
  if (env.ALLOW_PAYMENT_SIMULATOR) {
    productionErrors.push("ALLOW_PAYMENT_SIMULATOR must not be true in production");
  }

  // CORS/links publicos nao podem apontar para localhost em producao.
  if (usesLocalhost(env.FRONTEND_URL)) {
    productionErrors.push("FRONTEND_URL must not point to localhost in production");
  }
  if (usesLocalhost(env.APP_PUBLIC_URL)) {
    productionErrors.push("APP_PUBLIC_URL must not point to localhost in production");
  }

  if (!env.DISCORD_CLIENT_ID) {
    productionErrors.push("DISCORD_CLIENT_ID is required in production");
  }
  if (!env.DISCORD_CLIENT_SECRET) {
    productionErrors.push("DISCORD_CLIENT_SECRET is required in production");
  }
  if (!env.DISCORD_REDIRECT_URI) {
    productionErrors.push("DISCORD_REDIRECT_URI is required in production");
  }

  // E-mail real obrigatorio: "console" e um mock de desenvolvimento.
  if (env.EMAIL_PROVIDER !== "resend") {
    productionErrors.push('EMAIL_PROVIDER must be "resend" in production (console is a dev-only mock)');
  }
  if (env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY) {
    productionErrors.push("RESEND_API_KEY is required when EMAIL_PROVIDER=resend");
  }

  // reCAPTCHA nao pode ser desativado por engano em producao.
  if (!env.RECAPTCHA_ENABLED) {
    productionErrors.push("RECAPTCHA_ENABLED must be true in production");
  }
  if (env.RECAPTCHA_ENABLED && !env.RECAPTCHA_SECRET_KEY) {
    productionErrors.push("RECAPTCHA_SECRET_KEY is required when RECAPTCHA_ENABLED=true");
  }

  // Reset em massa da Escala de Recompensas exige codigo de confirmacao em producao.
  if (!env.ADMIN_RESET_CONFIRMATION_CODE) {
    productionErrors.push("ADMIN_RESET_CONFIRMATION_CODE is required in production");
  }

  // Webhook do watcher externo de missoes: se o secret nao estiver definido em prod,
  // o endpoint fecha para todo mundo (503) e o watcher nunca consegue entregar eventos.
  if (!env.BATTLE_PASS_WEBHOOK_SECRET) {
    productionErrors.push("BATTLE_PASS_WEBHOOK_SECRET is required in production");
  }
  if (!env.DISCORD_CONTENT_WEBHOOK_SECRET) {
    productionErrors.push("DISCORD_CONTENT_WEBHOOK_SECRET is required in production");
  }
  if (!env.PENDING_GAME_ACCOUNT_ENCRYPTION_KEY) {
    productionErrors.push("PENDING_GAME_ACCOUNT_ENCRYPTION_KEY is required in production");
  }

  {
    const required = [
      ["INTER_CLIENT_ID", env.INTER_CLIENT_ID],
      ["INTER_CLIENT_SECRET", env.INTER_CLIENT_SECRET],
      ["INTER_CERT_PATH", env.INTER_CERT_PATH],
      ["INTER_KEY_PATH", env.INTER_KEY_PATH],
      ["INTER_PIX_KEY", env.INTER_PIX_KEY],
      ["INTER_WEBHOOK_URL", env.INTER_WEBHOOK_URL]
    ] as const;
    for (const [name, value] of required) if (!value) productionErrors.push(`${name} is required in production`);
    for (const [name, value] of [["INTER_BASE_URL", env.INTER_BASE_URL], ["INTER_TOKEN_URL", env.INTER_TOKEN_URL], ["INTER_WEBHOOK_URL", env.INTER_WEBHOOK_URL]] as const) {
      if (value && !value.startsWith("https://")) productionErrors.push(`${name} must use HTTPS in production`);
    }
    for (const [name, path] of [["INTER_CERT_PATH", env.INTER_CERT_PATH], ["INTER_KEY_PATH", env.INTER_KEY_PATH]] as const) {
      if (path) {
        try { accessSync(path, fsConstants.R_OK); } catch { productionErrors.push(`${name} must point to a readable mounted file`); }
      }
    }
    if (/sandbox|uatinter/i.test(env.INTER_BASE_URL)) productionErrors.push("INTER_BASE_URL must not point to sandbox in production");
  }

  if (productionErrors.length > 0) {
    console.error(
      "Invalid production environment configuration:\n" +
        productionErrors.map((message) => `  - ${message}`).join("\n")
    );
    process.exit(1);
  }
}

if (env.RECAPTCHA_ENABLED && !env.RECAPTCHA_SECRET_KEY) {
  console.error(
    "Invalid environment configuration: RECAPTCHA_SECRET_KEY is required when RECAPTCHA_ENABLED=true"
  );
  process.exit(1);
}
