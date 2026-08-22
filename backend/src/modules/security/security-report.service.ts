import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import {
  securityReportRepository,
  type SecurityEventRow
} from "./security-report.repository.js";

// Limite defensivo da lista de logins bem-sucedidos (secao "c"). Nao limita o resumo nem a
// deteccao de suspeitos (esses agregam TODOS os eventos do dia); apenas evita devolver um
// array gigante em dia de pico. Quando estourado, os 500 mais recentes vao + truncated=true.
const SUCCESSFUL_LOGINS_LIMIT = 500;

// Categorizacao dos eventos de security_events em grupos com nome amigavel (aprovada pelo
// produto). Ordem = ordem de exibicao no resumo. Qualquer eventType fora deste mapa cai no
// balde "Outros" (nunca some do relatorio, inclusive eventos futuros ainda nao mapeados).
const EVENT_GROUPS: { name: string; eventTypes: string[] }[] = [
  {
    name: "Login",
    eventTypes: ["LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT", "INVALID_SESSION"]
  },
  {
    name: "Bloqueios de acesso",
    eventTypes: ["LOGIN_BLOCKED_ACCOUNT_LOCKED", "LOGIN_BLOCKED_EMAIL_NOT_VERIFIED"]
  },
  {
    name: "reCAPTCHA",
    eventTypes: [
      "LOGIN_REJECTED_RECAPTCHA",
      "REGISTER_REJECTED_RECAPTCHA",
      "RECAPTCHA_FALLBACK_RATE_LIMITED",
      "RECAPTCHA_FALLBACK_ISSUED",
      "RECAPTCHA_FALLBACK_VERIFIED",
      "RECAPTCHA_FALLBACK_FAILED"
    ]
  },
  {
    name: "Rate limit",
    eventTypes: [
      "LOGIN_BLOCKED_RATE_LIMIT",
      "REGISTER_BLOCKED_RATE_LIMIT",
      "ADMIN_WRITE_BLOCKED_RATE_LIMIT",
      "ADMIN_READ_BLOCKED_RATE_LIMIT",
      "ACCOUNT_MIGRATION_BLOCKED_RATE_LIMIT"
    ]
  },
  {
    name: "CSRF / Origem",
    eventTypes: ["CSRF_FAILED", "FORBIDDEN_ORIGIN"]
  },
  {
    name: "Registro & e-mail",
    eventTypes: [
      "REGISTER_CREATED",
      "REGISTER_CREATED_WITHOUT_GAME_ACCOUNT",
      "REGISTER_GAME_ACCOUNT_CREATE_ATTEMPT",
      "REGISTER_GAME_ACCOUNT_CREATE_FAILED",
      "REGISTER_GAME_ACCOUNT_CREATED",
      "REGISTER_GF_ACCOUNT_CREATED_PENDING_FALLBACK",
      "EMAIL_VERIFY_REQUESTED",
      "EMAIL_VERIFY_FAILED",
      "EMAIL_VERIFIED",
      "EMAIL_VERIFY_CODE_FAILED",
      "EMAIL_VERIFIED_CODE",
      "SENSITIVE_ACTION_BLOCKED_EMAIL_NOT_VERIFIED",
      "DASHBOARD_BLOCKED_EMAIL_NOT_VERIFIED"
    ]
  },
  {
    name: "Senha",
    eventTypes: [
      "PASSWORD_RESET_REQUESTED",
      "PASSWORD_RESET_FAILED",
      "PASSWORD_RESET_SUCCESS",
      "SESSIONS_REVOKED_PASSWORD_RESET"
    ]
  }
];

const OTHERS_GROUP = "Outros";

// eventType -> grupo. Construido uma vez a partir de EVENT_GROUPS.
const eventTypeToGroup = new Map<string, string>();
for (const group of EVENT_GROUPS) {
  for (const eventType of group.eventTypes) {
    eventTypeToGroup.set(eventType, group.name);
  }
}

// Ordem de exibicao dos grupos (a de EVENT_GROUPS, com "Outros" sempre por ultimo).
const GROUP_ORDER = [...EVENT_GROUPS.map((g) => g.name), OTHERS_GROUP];

// Conjuntos usados na deteccao de suspeitos.
const LOGIN_FAILED = "LOGIN_FAILED";
const RECAPTCHA_REJECTION_TYPES = new Set([
  "LOGIN_REJECTED_RECAPTCHA",
  "REGISTER_REJECTED_RECAPTCHA",
  "RECAPTCHA_FALLBACK_FAILED"
]);
const CSRF_ORIGIN_TYPES = new Set(["CSRF_FAILED", "FORBIDDEN_ORIGIN"]);
const ACCOUNT_LOCKED = "LOGIN_BLOCKED_ACCOUNT_LOCKED";

type SuspectReason = { code: string; label: string; count: number };

type IpAccumulator = {
  ipHash: string;
  loginFailed: number;
  recaptchaRejected: number;
  csrfOrigin: number;
  total: number;
  lastUserAgent: string | null;
  lastAt: Date;
};

type AccountAccumulator = {
  userId: string;
  email: string | null;
  name: string | null;
  loginFailed: number;
  accountLocked: number;
  total: number;
  lastUserAgent: string | null;
  lastAt: Date;
};

export class SecurityReportService {
  // Relatorio diario interpretado. Percorre security_events em paginas e mantem apenas
  // agregados + os 500 logins mais recentes, sem materializar o dia inteiro em memoria.
  async getDailyReport(date: string) {
    const { start, end } = parseBrtDayRange(date);

    const countByEventType = new Map<string, number>();
    const ipStats = new Map<string, IpAccumulator>();
    const accountStats = new Map<string, AccountAccumulator>();
    const successfulLogins: SecurityEventRow[] = [];
    let totalEvents = 0;
    let successfulLoginTotal = 0;
    let afterId: string | undefined;

    do {
      const page = await securityReportRepository.findEventsPage(
        start, end, afterId, env.SECURITY_REPORT_PAGE_SIZE
      );
      if (page.length === 0) break;
      for (const event of page) {
        totalEvents += 1;
        countByEventType.set(event.eventType, (countByEventType.get(event.eventType) ?? 0) + 1);
        accumulateSuspectEvent(event, ipStats, accountStats);
        if (event.eventType === "LOGIN_SUCCESS") {
          successfulLoginTotal += 1;
          successfulLogins.push(event);
          successfulLogins.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          if (successfulLogins.length > SUCCESSFUL_LOGINS_LIMIT) successfulLogins.pop();
        }
      }
      afterId = page.at(-1)!.id;
      if (page.length < env.SECURITY_REPORT_PAGE_SIZE) break;
    } while (afterId);

    return {
      date,
      range: {
        startUtc: start.toISOString(),
        endUtc: end.toISOString(),
        timezone: "America/Sao_Paulo (UTC-3)"
      },
      thresholds: {
        ipFailure: env.SECURITY_REPORT_IP_FAILURE_THRESHOLD,
        accountFailure: env.SECURITY_REPORT_ACCOUNT_FAILURE_THRESHOLD,
        recaptchaIp: env.SECURITY_REPORT_RECAPTCHA_IP_THRESHOLD
      },
      summary: buildSummary(countByEventType, totalEvents),
      suspects: buildSuspects(ipStats, accountStats),
      successfulLogins: buildSuccessfulLogins(successfulLogins, successfulLoginTotal)
    };
  }
}

export const securityReportService = new SecurityReportService();

// --- helpers ---

// Converte "YYYY-MM-DD" na faixa [start, end) em UTC correspondente ao dia BRT (UTC-3 fixo,
// mesmo criterio do dashboard de receita): 00:00 BRT = 03:00 UTC. Valida formato e data real
// (rejeita 2026-02-30, mes 13, dia 00) pelo round-trip dos componentes UTC.
function parseBrtDayRange(date: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);

  if (!match) {
    throw new AppError(400, "BAD_REQUEST", "Parametro date invalido (esperado YYYY-MM-DD).");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  // 03:00 UTC nao cruza limite de data, entao os getters UTC devolvem os componentes
  // originais quando a data existe; Date.UTC normaliza overflow (mes 13, dia 32) e o
  // round-trip abaixo detecta a divergencia.
  const start = new Date(Date.UTC(year, month - 1, day, 3, 0, 0));

  if (
    start.getUTCFullYear() !== year ||
    start.getUTCMonth() !== month - 1 ||
    start.getUTCDate() !== day
  ) {
    throw new AppError(400, "BAD_REQUEST", "Data inexistente.");
  }

  const end = new Date(Date.UTC(year, month - 1, day + 1, 3, 0, 0));

  return { start, end };
}

// Formata um instante UTC como horario BRT "YYYY-MM-DD HH:mm:ss" (UTC-3 fixo).
function toBrtString(date: Date): string {
  const brt = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");

  return (
    `${brt.getUTCFullYear()}-${pad(brt.getUTCMonth() + 1)}-${pad(brt.getUTCDate())} ` +
    `${pad(brt.getUTCHours())}:${pad(brt.getUTCMinutes())}:${pad(brt.getUTCSeconds())}`
  );
}

// (a) Resumo geral: total por grupo amigavel + sub-contagem por eventType. Grupos vazios
// sao omitidos; a ordem segue GROUP_ORDER ("Outros" por ultimo).
function buildSummary(countByEventType: Map<string, number>, totalEvents: number) {
  const groups = new Map<string, { total: number; byEventType: Map<string, number> }>();

  for (const [eventType, count] of countByEventType) {
    const groupName = eventTypeToGroup.get(eventType) ?? OTHERS_GROUP;
    const group = groups.get(groupName) ?? { total: 0, byEventType: new Map() };
    group.total += count;
    group.byEventType.set(eventType, count);
    groups.set(groupName, group);
  }

  const byGroup = GROUP_ORDER.filter((name) => groups.has(name)).map((name) => {
    const group = groups.get(name)!;

    return {
      group: name,
      total: group.total,
      byEventType: [...group.byEventType.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([eventType, count]) => ({ eventType, count }))
    };
  });

  return {
    totalEvents,
    byGroup
  };
}

// (b) Suspeitos: agrega por ip_hash e por userId e destaca quando cruza os limiares (por env)
// ou em condicoes sempre-destacadas (conta travada, CSRF/origem). Cada item traz contagens,
// ip_hash/userAgent, e-mail/nome (via join quando userId presente) e os motivos do destaque.
function accumulateSuspectEvent(
  event: SecurityEventRow,
  ipStats: Map<string, IpAccumulator>,
  accountStats: Map<string, AccountAccumulator>
) {
  if (event.ipHash) {
      const ip = ipStats.get(event.ipHash) ?? {
        ipHash: event.ipHash,
        loginFailed: 0,
        recaptchaRejected: 0,
        csrfOrigin: 0,
        total: 0,
        lastUserAgent: null,
        lastAt: event.createdAt
      };
      ip.total += 1;
      if (event.eventType === LOGIN_FAILED) ip.loginFailed += 1;
      if (RECAPTCHA_REJECTION_TYPES.has(event.eventType)) ip.recaptchaRejected += 1;
      if (CSRF_ORIGIN_TYPES.has(event.eventType)) ip.csrfOrigin += 1;
      if (event.createdAt >= ip.lastAt) {
        ip.lastAt = event.createdAt;
        ip.lastUserAgent = event.userAgent ?? ip.lastUserAgent;
      }
      ipStats.set(event.ipHash, ip);
  }

  if (event.userId) {
      const account = accountStats.get(event.userId) ?? {
        userId: event.userId,
        email: event.user?.email ?? null,
        name: event.user?.name ?? null,
        loginFailed: 0,
        accountLocked: 0,
        total: 0,
        lastUserAgent: null,
        lastAt: event.createdAt
      };
      account.total += 1;
      if (event.eventType === LOGIN_FAILED) account.loginFailed += 1;
      if (event.eventType === ACCOUNT_LOCKED) account.accountLocked += 1;
      if (event.createdAt >= account.lastAt) {
        account.lastAt = event.createdAt;
        account.lastUserAgent = event.userAgent ?? account.lastUserAgent;
      }
      accountStats.set(event.userId, account);
  }
}

function buildSuspects(
  ipStats: Map<string, IpAccumulator>,
  accountStats: Map<string, AccountAccumulator>
) {
  const ipFailureThreshold = env.SECURITY_REPORT_IP_FAILURE_THRESHOLD;
  const accountFailureThreshold = env.SECURITY_REPORT_ACCOUNT_FAILURE_THRESHOLD;
  const recaptchaThreshold = env.SECURITY_REPORT_RECAPTCHA_IP_THRESHOLD;

  const byIp = [...ipStats.values()]
    .map((ip) => {
      const reasons: SuspectReason[] = [];

      if (ip.loginFailed >= ipFailureThreshold) {
        reasons.push({
          code: "IP_LOGIN_FAILURES",
          label: "Multiplas falhas de login do mesmo IP (possivel bot/forca bruta)",
          count: ip.loginFailed
        });
      }
      if (ip.recaptchaRejected >= recaptchaThreshold) {
        reasons.push({
          code: "IP_RECAPTCHA_REJECTIONS",
          label: "Muitas rejeicoes de reCAPTCHA do mesmo IP (trafego automatizado)",
          count: ip.recaptchaRejected
        });
      }
      if (ip.csrfOrigin >= 1) {
        reasons.push({
          code: "IP_CSRF_OR_ORIGIN",
          label: "Falhas de CSRF/origem do mesmo IP",
          count: ip.csrfOrigin
        });
      }

      return { ip, reasons };
    })
    .filter((entry) => entry.reasons.length > 0)
    .sort((a, b) => b.ip.loginFailed - a.ip.loginFailed || b.ip.total - a.ip.total)
    .map((entry) => ({
      ipHash: entry.ip.ipHash,
      userAgent: entry.ip.lastUserAgent,
      loginFailedCount: entry.ip.loginFailed,
      recaptchaRejectedCount: entry.ip.recaptchaRejected,
      csrfOrOriginCount: entry.ip.csrfOrigin,
      totalEvents: entry.ip.total,
      reasons: entry.reasons
    }));

  const byAccount = [...accountStats.values()]
    .map((account) => {
      const reasons: SuspectReason[] = [];

      if (account.loginFailed >= accountFailureThreshold) {
        reasons.push({
          code: "ACCOUNT_LOGIN_FAILURES",
          label: "Falhas de login repetidas na mesma conta (ataque direcionado)",
          count: account.loginFailed
        });
      }
      if (account.accountLocked >= 1) {
        reasons.push({
          code: "ACCOUNT_LOCKED",
          label: "Conta bloqueada por tentativas de login",
          count: account.accountLocked
        });
      }

      return { account, reasons };
    })
    .filter((entry) => entry.reasons.length > 0)
    .sort(
      (a, b) =>
        b.account.loginFailed - a.account.loginFailed || b.account.total - a.account.total
    )
    .map((entry) => ({
      userId: entry.account.userId,
      email: entry.account.email,
      name: entry.account.name,
      userAgent: entry.account.lastUserAgent,
      loginFailedCount: entry.account.loginFailed,
      accountLockedCount: entry.account.accountLocked,
      totalEvents: entry.account.total,
      reasons: entry.reasons
    }));

  return { byIp, byAccount };
}

// (c) Logins bem-sucedidos do dia (visao de atividade normal). Mais recentes primeiro, com
// limite defensivo de 500 (truncated=true quando estourado). e-mail/nome via join.
function buildSuccessfulLogins(successful: SecurityEventRow[], total: number) {
  const truncated = total > SUCCESSFUL_LOGINS_LIMIT;
  const items = successful
    .map((event) => ({
      at: event.createdAt.toISOString(),
      atBrt: toBrtString(event.createdAt),
      email: event.user?.email ?? null,
      name: event.user?.name ?? null,
      ipHash: event.ipHash,
      userAgent: event.userAgent
    }));

  return {
    total,
    limit: SUCCESSFUL_LOGINS_LIMIT,
    truncated,
    items
  };
}
