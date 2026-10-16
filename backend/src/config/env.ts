import { config } from "dotenv";
import { z } from "zod";

config({ path: process.env.DOTENV_CONFIG_PATH ?? ".env" });

// Nesta topologia o par TCP do Fastify e o Nginx local. O Nginx deve validar
// Cloudflare e SOBRESCREVER X-Forwarded-For antes de confiar neste salto.
const DEFAULT_TRUSTED_PROXY_CIDRS = "127.0.0.1/32,::1/128";

const proxyCidrsSchema = z
  .string()
  .default(DEFAULT_TRUSTED_PROXY_CIDRS)
  .transform((value) => value.split(",").map((cidr) => cidr.trim()).filter(Boolean))
  .refine((cidrs) => cidrs.length > 0, "TRUSTED_PROXY_CIDRS must contain at least one CIDR");

const booleanStringSchema = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

export function isStrongAdminConfirmationCode(value: string) {
  return value.length >= 20 && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("production"),
  HOST: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(3333),
  // Somente estes pares conectados podem fornecer X-Forwarded-For para req.ip.
  // Em producao, configure o Nginx para sobrescrever XFF antes de ativar o backend.
  TRUSTED_PROXY_CIDRS: proxyCidrsSchema,
  EXTERNAL_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  FRONTEND_URL: z.string().url().default("http://localhost:5173"),
  CORS_ORIGIN: z.string().default(""),
  APP_PUBLIC_URL: z.string().url().default("http://localhost:5173"),
  SESSION_COOKIE_NAME: z.string().min(1).default("site_universe_session"),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(7),
  SESSION_SHORT_TTL_HOURS: z.coerce.number().int().positive().default(12),
  // Corte por INATIVIDADE, complementar ao TTL absoluto acima. Uma sessao parada
  // por mais que esta janela deixa de ser valida mesmo dentro dos 7 dias
  // absolutos, encurtando a vida util de um cookie vazado.
  SESSION_IDLE_TIMEOUT_HOURS: z.coerce.number().int().positive().default(48),
  SECURITY_EVENT_HMAC_KEY: z.string().min(32).optional(),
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
  // Tempo fixo (+ jitter) das respostas de cadastro, esqueci a senha e reenvio de
  // verificacao. Esconde a diferenca de custo entre e-mail existente e inexistente.
  AUTH_UNIFORM_RESPONSE_MS: z.coerce.number().int().min(0).max(10000).default(1500),
  AUTH_UNIFORM_RESPONSE_JITTER_MS: z.coerce.number().int().min(0).max(2000).default(250),
  PASSWORD_RESET_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_GLOBAL_WINDOW: z.string().min(1).default("1 minute"),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  LOGIN_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  LOGIN_ACCOUNT_LOCK_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_ACCOUNT_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  LOGIN_SOFT_THROTTLE_BASE_SECONDS: z.coerce.number().int().min(1).max(60).default(2),
  REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  REGISTER_RATE_LIMIT_WINDOW: z.string().min(1).default("10 minutes"),
  PASSWORD_RESET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  PASSWORD_RESET_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  PAYMENT_CREATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  PAYMENT_CREATION_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  COUPON_VALIDATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  COUPON_VALIDATION_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  EMAIL_VERIFICATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  EMAIL_VERIFICATION_RATE_LIMIT_WINDOW: z.string().min(1).default("15 minutes"),
  RANKING_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  RANKING_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  CODEX_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  CODEX_RATE_LIMIT_WINDOW: z.string().min(1).default("1 minute"),
  RECAPTCHA_ENABLED: booleanStringSchema.default(false),
  // reCAPTCHA v2 checkbox ("I'm not a robot"). success/hostname only — sem score.
  RECAPTCHA_V2_SECRET_KEY: z.string().optional(),
  RECAPTCHA_ALLOWED_HOSTNAMES: z.string().default("").transform((value) => value.split(",").map((item) => item.trim()).filter(Boolean)),
  RECAPTCHA_TOKEN_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(120),
  // reCAPTCHA v2 nao tem score/faixa intermediaria, entao o fallback por e-mail
  // (codigo de 6 digitos) nao e mais acionado por reCAPTCHA. As variaveis abaixo
  // ficam reservadas por enquanto (usadas pelo servico de fallback) e podem ser
  // removidas quando esse codigo for descontinuado.
  RECAPTCHA_FALLBACK_TTL_MINUTES: z.coerce.number().int().positive().default(10),
  RECAPTCHA_FALLBACK_MAX_PER_HOUR: z.coerce.number().int().positive().default(3),
  RECAPTCHA_FALLBACK_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  SINGLE_ACTIVE_SESSION: booleanStringSchema.default(false),
  // Segundo fator para contas ADMIN: apos a senha correta, o login exige o codigo de 6
  // digitos enviado ao e-mail da conta (mesmo fluxo de desafio do frontend).
  ADMIN_LOGIN_EMAIL_CODE_REQUIRED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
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
  // Processamento continuo da fila de entregas. Vazio desativa o cron; o comando
  // one-shot continua disponivel para reconciliacao/operacao manual.
  GAME_DELIVERY_CRON_EXPRESSION: z.string().default("*/5 * * * *"),
  BATTLE_PASS_QUEST_SYNC_ENABLED: booleanStringSchema.default(false),
  BATTLE_PASS_ELIGIBLE_QUEST_IDS: z.string().default(""),
  BATTLE_PASS_XP_PER_LEVEL: z.coerce.number().int().positive().default(100),
  BATTLE_PASS_MAX_LEVEL: z.coerce.number().int().positive().default(25),
  BATTLE_PASS_SITE_VISIT_XP: z.coerce.number().int().positive().default(1),
  // Controla somente novas compras/visibilidade da trilha Premium. Entitlements
  // ACTIVE continuam visiveis e resgataveis mesmo quando a venda esta desligada.
  BATTLE_PASS_PREMIUM_ENABLED: booleanStringSchema.default(true),
  DISCORD_CONTENT_WEBHOOK_SECRET: z.string().min(16).optional(),
  // Cron de vitorias de Arena: intervalo entre execucoes. Expressao node-cron.
  // Padrao a cada 10 minutos. Se vazio, o cron nao e registrado.
  BATTLE_PASS_ARENA_CRON_EXPRESSION: z.string().default("*/10 * * * *"),
  // Vitorias necessarias por bloco de progresso do Passe (repetivel dentro do mes).
  BATTLE_PASS_ARENA_WINS_PER_BLOCK: z.coerce.number().int().positive().default(5),
  // Cron de polling do estado das missoes do Passe (le a funcao somente-leitura
  // public.mission_get no banco do jogo). Roda a cada 2 minutos por padrao —
  // bem mais rapido que o de Arena, porque o jogador espera ver o XP da missao
  // logo depois de entrega-la. Se vazio, o cron nao e registrado.
  BATTLE_PASS_MISSION_CRON_EXPRESSION: z.string().default("*/2 * * * *"),
  // Reconciliacao de cobrancas Pix do Passe Premium com a Woovi (recupera pagamentos
  // cujo webhook nao chegou). Padrao a cada 5 minutos. Se vazio, o cron nao e registrado.
  BATTLE_PASS_PREMIUM_RECONCILE_CRON_EXPRESSION: z.string().default("*/5 * * * *"),
  // Maximo de consultas a Woovi por execucao da reconciliacao.
  BATTLE_PASS_PREMIUM_RECONCILE_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(20),
  // Reconciliacao GERAL de compras Woovi (Royal Coin) sem webhook. DESABILITADA por
  // padrao (vazio = cron nao registrado): so ativar depois da reconciliacao manual
  // dos pedidos com AP entregue a mao (docs/woovi-payment-reconciliation.md).
  // Sugestao ao ativar: "*/5 * * * *". Pedidos do Passe Premium ficam no cron proprio.
  WOOVI_PAYMENT_RECONCILE_CRON_EXPRESSION: z.string().default(""),
  // Maximo de consultas a Woovi por execucao.
  WOOVI_PAYMENT_RECONCILE_BATCH_SIZE: z.coerce.number().int().min(1).max(50).default(10),
  INVITATION_ACTIVITY_CRON_EXPRESSION: z.string().default("5 0 * * *"),
  GAME_ACCOUNT_CREATION_ENABLED: booleanStringSchema.default(true),
  PENDING_GAME_ACCOUNT_ENCRYPTION_KEY: z.string().min(43).optional(),
  // Habilita o simulador de pagamento (POST /dev/payments/simulate-approved).
  // PROIBIDO em producao: o bloco de boot abaixo derruba o startup se isto for
  // true quando NODE_ENV=production. So tem efeito junto com NODE_ENV=development.
  ALLOW_PAYMENT_SIMULATOR: booleanStringSchema.default(false),
  // Woovi Pix e o unico provider de pagamento ativo. As credenciais sao
  // opcionais em desenvolvimento/teste para permitir execucao com mocks.
  WOOVI_APP_ID: z.string().min(1).optional(),
  WOOVI_BASE_URL: z.string().url().default("https://api.woovi.com"),
  // Chave publica PEM usada para validar x-webhook-signature com RSA-SHA256.
  WOOVI_WEBHOOK_PUBLIC_KEY: z.string().min(1).optional(),
  // Liga/desliga a Escala de Recompensas inteira (menu, rotas do frontend e endpoints
  // publicos ficam indisponiveis quando false). Usado para manter a feature totalmente
  // fora do beta (ainda nao existe no lancamento beta, so no lancamento oficial) sem
  // remover dados de reward_tiers/reward_tier_items - basta voltar para true (ou remover
  // a variavel, ja que o default e true) quando o lancamento oficial acontecer, sem
  // deploy de codigo. Independente de REWARD_SCALE_VISIBLE_TIERS_LIMIT: esta flag decide
  // SE a Escala existe; aquela decide QUANTOS ranks aparecem quando ela existe.
  WIKI_PUBLIC_ENABLED: booleanStringSchema.default(false),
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
  // Segundo fator operacional para recargas/envios acima dos limiares de alto valor.
  // Deve ser diferente do codigo geral de confirmacao em producao.
  ADMIN_HIGH_VALUE_CONFIRMATION_CODE: z.string().optional(),
  ADMIN_API_KEY_DEFAULT_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(90),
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
  ADMIN_READ_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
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
  SECURITY_EVENT_WRITE_LIMIT: z.coerce.number().int().positive().default(20),
  SECURITY_EVENT_WRITE_WINDOW_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  SECURITY_REPORT_PAGE_SIZE: z.coerce.number().int().min(100).max(5000).default(1000),
  DATA_RETENTION_CRON_EXPRESSION: z.string().min(1).default("17 3 * * *"),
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
export const serverHost = env.HOST ?? "127.0.0.1";

// Em producao, configuracao insegura/incompleta deve impedir o boot. Evita rodar
// com pagamento mock/sandbox, e-mail mock, reCAPTCHA desligado por engano, CORS
// apontando para localhost ou segredos ausentes. NAO afeta desenvolvimento local
// (todo este bloco so roda quando NODE_ENV=production).
if (isProduction) {
  const productionErrors: string[] = [];
  if (!env.HOST) productionErrors.push("HOST is required in production");
  if (!env.SECURITY_EVENT_HMAC_KEY) {
    productionErrors.push("SECURITY_EVENT_HMAC_KEY is required in production");
  }
  const usesLocalhost = (value: string) => /localhost|127\.0\.0\.1/i.test(value);
  const usesHttps = (value: string) => {
    try { return new URL(value).protocol === "https:"; } catch { return false; }
  };
  const isPrivateGfHost = (value: string | undefined) => {
    if (!value) return true;
    const host = value.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host === "::1" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
    const match = host.match(/^172\.(\d+)\./);
    return Boolean(match && Number(match[1]) >= 16 && Number(match[1]) <= 31);
  };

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
  if (!usesHttps(env.FRONTEND_URL)) productionErrors.push("FRONTEND_URL must use HTTPS in production");
  if (!usesHttps(env.APP_PUBLIC_URL)) productionErrors.push("APP_PUBLIC_URL must use HTTPS in production");
  const corsOrigins = env.CORS_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean);
  if (corsOrigins.some((origin) => !usesHttps(origin))) productionErrors.push("CORS_ORIGIN entries must use HTTPS in production");

  if (!env.DISCORD_CLIENT_ID) {
    productionErrors.push("DISCORD_CLIENT_ID is required in production");
  }
  if (!env.DISCORD_CLIENT_SECRET) {
    productionErrors.push("DISCORD_CLIENT_SECRET is required in production");
  }
  if (!env.DISCORD_REDIRECT_URI) {
    productionErrors.push("DISCORD_REDIRECT_URI is required in production");
  } else if (!usesHttps(env.DISCORD_REDIRECT_URI)) {
    productionErrors.push("DISCORD_REDIRECT_URI must use HTTPS in production");
  }

  if (!env.GF_DB_SSL && !isPrivateGfHost(env.GF_DB_HOST)) {
    // Excecao operacional temporaria: alguns bancos do jogo ainda nao oferecem SSL.
    // Mantem o risco visivel em cada startup, sem impedir os demais servicos de subir.
    console.warn(
      `AVISO DE SEGURANCA: conexao com o banco do jogo configurada SEM SSL ` +
      `(GF_DB_SSL=false) para host nao reconhecido como privado/loopback ` +
      `(GF_DB_HOST=${env.GF_DB_HOST}). Trafego para este banco pode estar sendo ` +
      `enviado sem criptografia. Confirme com o administrador do banco se SSL e ` +
      `suportado e, se for, reative GF_DB_SSL=true assim que possivel.`
    );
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
  if (env.RECAPTCHA_ENABLED && !env.RECAPTCHA_V2_SECRET_KEY) {
    productionErrors.push("RECAPTCHA_V2_SECRET_KEY is required when RECAPTCHA_ENABLED=true");
  }

  // Reset em massa da Escala de Recompensas exige codigo de confirmacao em producao.
  if (!env.ADMIN_RESET_CONFIRMATION_CODE) {
    productionErrors.push("ADMIN_RESET_CONFIRMATION_CODE is required in production");
  } else if (!isStrongAdminConfirmationCode(env.ADMIN_RESET_CONFIRMATION_CODE)) {
    productionErrors.push(
      "ADMIN_RESET_CONFIRMATION_CODE must have at least 20 characters, one number and one special character in production"
    );
  }
  if (!env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE) {
    productionErrors.push("ADMIN_HIGH_VALUE_CONFIRMATION_CODE is required in production");
  } else if (!isStrongAdminConfirmationCode(env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE)) {
    productionErrors.push(
      "ADMIN_HIGH_VALUE_CONFIRMATION_CODE must have at least 20 characters, one number and one special character in production"
    );
  } else if (env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE === env.ADMIN_RESET_CONFIRMATION_CODE) {
    productionErrors.push("ADMIN_HIGH_VALUE_CONFIRMATION_CODE must differ from ADMIN_RESET_CONFIRMATION_CODE");
  }

  if (!env.DISCORD_CONTENT_WEBHOOK_SECRET) {
    productionErrors.push("DISCORD_CONTENT_WEBHOOK_SECRET is required in production");
  }
  if (!env.PENDING_GAME_ACCOUNT_ENCRYPTION_KEY) {
    productionErrors.push("PENDING_GAME_ACCOUNT_ENCRYPTION_KEY is required in production");
  }

  {
    const required = [
      ["WOOVI_APP_ID", env.WOOVI_APP_ID],
      ["WOOVI_WEBHOOK_PUBLIC_KEY", env.WOOVI_WEBHOOK_PUBLIC_KEY]
    ] as const;
    for (const [name, value] of required) if (!value) productionErrors.push(`${name} is required in production`);
    if (!env.WOOVI_BASE_URL.startsWith("https://")) productionErrors.push("WOOVI_BASE_URL must use HTTPS in production");
    if (/sandbox/i.test(env.WOOVI_BASE_URL)) productionErrors.push("WOOVI_BASE_URL must not point to sandbox in production");
  }

  if (productionErrors.length > 0) {
    console.error(
      "Invalid production environment configuration:\n" +
        productionErrors.map((message) => `  - ${message}`).join("\n")
    );
    process.exit(1);
  }
}

if (env.RECAPTCHA_ENABLED && !env.RECAPTCHA_V2_SECRET_KEY) {
  console.error(
    "Invalid environment configuration: RECAPTCHA_V2_SECRET_KEY is required when RECAPTCHA_ENABLED=true"
  );
  process.exit(1);
}
