import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import {
  SECURITY_EVENT_TYPES, SECURITY_GROUP_ORDER, classifySecurityEvent,
  eventTypesForGroup, eventTypesForSeverity, isKnownSecurityGroup,
  isSecuritySeverity, type SecurityActivityCategory, type SecuritySeverity
} from "./security-event-classification.js";
import {
  calculateAccountRisk, calculateDailyRisk, calculateIpRisk, type RiskFactorCode
} from "./security-risk.js";
import { securityReportRepository, type SecurityEventRow } from "./security-report.repository.js";

const SUCCESSFUL_LOGINS_LIMIT = 500;
const EVENTS_DEFAULT_PAGE_SIZE = 50;
const EVENTS_MAX_PAGE_SIZE = 100;
const MULTI_ACCOUNT_THRESHOLD = 5;
const MULTI_ACCOUNT_WINDOW_MS = 3 * 60_000;
const MULTI_IP_ACCOUNT_THRESHOLD = 4;
const CONSECUTIVE_FAILURE_THRESHOLD = 7;
const RATE_LIMIT_PRECEDING_FAILURES = 3;
const RATE_LIMIT_WINDOW_MS = 5 * 60_000;
const LOGIN_FAILED = "LOGIN_FAILED";
const LOGIN_SUCCESS = "LOGIN_SUCCESS";
const ACCOUNT_LOCKED = "LOGIN_BLOCKED_ACCOUNT_LOCKED";
const LOGIN_RATE_LIMIT = "LOGIN_BLOCKED_RATE_LIMIT";
const RATE_LIMIT_TYPES = new Set([
  "LOGIN_BLOCKED_RATE_LIMIT", "REGISTER_BLOCKED_RATE_LIMIT", "ADMIN_WRITE_BLOCKED_RATE_LIMIT",
  "ADMIN_READ_BLOCKED_RATE_LIMIT", "ACCOUNT_MIGRATION_BLOCKED_RATE_LIMIT", "RECAPTCHA_FALLBACK_RATE_LIMITED"
]);
const BLOCK_TYPES = new Set(["LOGIN_BLOCKED_ACCOUNT_LOCKED", "LOGIN_BLOCKED_EMAIL_NOT_VERIFIED"]);
const RECAPTCHA_TYPES = new Set([
  "LOGIN_REJECTED_RECAPTCHA", "REGISTER_REJECTED_RECAPTCHA", "FORGOT_PASSWORD_REJECTED_RECAPTCHA",
  "RECAPTCHA_FALLBACK_RATE_LIMITED", "RECAPTCHA_FALLBACK_ISSUED", "RECAPTCHA_FALLBACK_VERIFIED",
  "RECAPTCHA_FALLBACK_FAILED"
]);
const RECAPTCHA_REJECTION_TYPES = new Set([
  "LOGIN_REJECTED_RECAPTCHA", "REGISTER_REJECTED_RECAPTCHA", "FORGOT_PASSWORD_REJECTED_RECAPTCHA",
  "RECAPTCHA_FALLBACK_FAILED"
]);
const CSRF_ORIGIN_TYPES = new Set(["CSRF_FAILED", "FORBIDDEN_ORIGIN"]);

type TimedIdentity = { at: Date; userId: string | null };
type TimedEvent = { at: Date; eventType: string };
type SuspectReason = { code: string; label: string; count: number };
type IpAccumulator = {
  ipHash: string; loginFailed: number; recaptchaRejected: number; csrfOrigin: number;
  accountLocked: number; rateLimit: number; total: number; firstAt: Date; lastAt: Date;
  lastUserAgent: string | null; failedKnownAccounts: Set<string>; failures: TimedIdentity[];
  loginOutcomes: TimedEvent[]; loginRateLimits: Date[];
};
type AccountAccumulator = {
  userId: string; email: string | null; name: string | null; loginFailed: number;
  accountLocked: number; total: number; firstAt: Date; lastAt: Date;
  lastUserAgent: string | null; failedIpHashes: Set<string>;
  failures: Array<{ at: Date; ipHash: string | null }>;
};

export type SecurityCorrelation = {
  type: string; severity: SecuritySeverity; title: string; description: string;
  firstSeenAt: string; lastSeenAt: string; ipHash: string | null; userId: string | null; count: number;
};

export class SecurityReportService {
  async getDailyReport(date: string) {
    const { start, end } = parseBrtDayRange(date);
    const countByEventType = new Map<string, number>();
    const ipStats = new Map<string, IpAccumulator>();
    const accountStats = new Map<string, AccountAccumulator>();
    const successfulLogins: SecurityEventRow[] = [];
    const timeline = buildEmptyTimeline(start);
    let totalEvents = 0;
    let successfulLoginTotal = 0;
    let afterId: string | undefined;

    do {
      const page = await securityReportRepository.findEventsPage(start, end, afterId, env.SECURITY_REPORT_PAGE_SIZE);
      if (page.length === 0) break;
      for (const event of page) {
        totalEvents += 1;
        countByEventType.set(event.eventType, (countByEventType.get(event.eventType) ?? 0) + 1);
        accumulateEvent(event, ipStats, accountStats);
        accumulateTimeline(event, start, timeline);
        if (event.eventType === LOGIN_SUCCESS) {
          successfulLoginTotal += 1;
          successfulLogins.push(event);
          successfulLogins.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          if (successfulLogins.length > SUCCESSFUL_LOGINS_LIMIT) successfulLogins.pop();
        }
      }
      afterId = page.at(-1)!.id;
      if (page.length < env.SECURITY_REPORT_PAGE_SIZE) break;
    } while (afterId);

    const correlations = buildCorrelations(ipStats, accountStats);
    const suspects = buildSuspects(ipStats, accountStats, correlations);
    return {
      date,
      range: { startUtc: start.toISOString(), endUtc: end.toISOString(), timezone: "America/Sao_Paulo (UTC-3)" },
      thresholds: {
        ipFailure: env.SECURITY_REPORT_IP_FAILURE_THRESHOLD,
        accountFailure: env.SECURITY_REPORT_ACCOUNT_FAILURE_THRESHOLD,
        recaptchaIp: env.SECURITY_REPORT_RECAPTCHA_IP_THRESHOLD,
        multiAccountIp: { accounts: MULTI_ACCOUNT_THRESHOLD, windowMinutes: 3 },
        multiIpAccount: MULTI_IP_ACCOUNT_THRESHOLD,
        consecutiveFailures: CONSECUTIVE_FAILURE_THRESHOLD,
        rateLimitAfterFailures: { failures: RATE_LIMIT_PRECEDING_FAILURES, windowMinutes: 5 }
      },
      metricsNote: "As métricas representam eventos registrados; eventos repetitivos podem ter persistência limitada.",
      summary: buildSummary(countByEventType, totalEvents),
      risk: buildDailyRisk(ipStats, accountStats, correlations),
      activity: buildActivity(countByEventType),
      timeline: { bucketMinutes: 30, items: timeline },
      suspects,
      correlations,
      recommendations: buildRecommendations(correlations),
      successfulLogins: buildSuccessfulLogins(successfulLogins, successfulLoginTotal)
    };
  }

  async getEvents(query: Record<string, unknown>) {
    const filters = parseEventsQuery(query);
    const resolvedUser = filters.email
      ? await securityReportRepository.findUserByNormalizedEmail(filters.email)
      : undefined;
    const accountNoMatches = Boolean(filters.email) && (
      !resolvedUser || Boolean(filters.userId && filters.userId !== resolvedUser.id)
    );
    const typeFilter = resolveEventTypeFilter(filters);
    const result = await securityReportRepository.findFilteredEvents({
      start: filters.start, end: filters.end, page: filters.page, pageSize: filters.pageSize,
      userId: resolvedUser?.id ?? filters.userId,
      ipHash: filters.ipHash,
      ...typeFilter,
      noMatches: accountNoMatches || typeFilter.noMatches
    });
    return {
      date: filters.date,
      metricsNote: "A listagem contém eventos registrados e pode refletir limitação de persistência de repetições.",
      filters: {
        group: filters.group ?? null, eventType: filters.eventType ?? null,
        severity: filters.severity ?? null, email: filters.email ?? null,
        userId: filters.userId ?? null,
        ipHash: filters.ipHash ?? null, startTime: filters.startTime ?? null, endTime: filters.endTime ?? null
      },
      pagination: {
        page: filters.page, pageSize: filters.pageSize, total: result.total,
        totalPages: Math.ceil(result.total / filters.pageSize)
      },
      account: resolvedUser ?? null,
      items: result.items.map(toSafeEvent)
    };
  }
}

export const securityReportService = new SecurityReportService();

export function parseBrtDayRange(date: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new AppError(400, "BAD_REQUEST", "Parametro date invalido (esperado YYYY-MM-DD).");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const start = new Date(Date.UTC(year, month - 1, day, 3, 0, 0));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month - 1 || start.getUTCDate() !== day) {
    throw new AppError(400, "BAD_REQUEST", "Data inexistente.");
  }
  return { start, end: new Date(Date.UTC(year, month - 1, day + 1, 3, 0, 0)) };
}

function toBrtString(date: Date): string {
  const brt = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${brt.getUTCFullYear()}-${pad(brt.getUTCMonth() + 1)}-${pad(brt.getUTCDate())} ${pad(brt.getUTCHours())}:${pad(brt.getUTCMinutes())}:${pad(brt.getUTCSeconds())}`;
}

function buildSummary(counts: Map<string, number>, totalEvents: number) {
  const groups = new Map<string, { total: number; byEventType: Map<string, number> }>();
  for (const [eventType, count] of counts) {
    const groupName = classifySecurityEvent(eventType).group;
    const group = groups.get(groupName) ?? { total: 0, byEventType: new Map() };
    group.total += count;
    group.byEventType.set(eventType, count);
    groups.set(groupName, group);
  }
  return {
    totalEvents,
    byGroup: SECURITY_GROUP_ORDER.filter((name) => groups.has(name)).map((name) => {
      const group = groups.get(name)!;
      return {
        group: name, total: group.total,
        byEventType: [...group.byEventType.entries()].sort((a, b) => b[1] - a[1])
          .map(([eventType, count]) => ({ eventType, count }))
      };
    })
  };
}

function buildActivity(counts: Map<string, number>) {
  const buckets: Record<SecurityActivityCategory, Array<Record<string, unknown>>> = { normal: [], protection: [], incident: [] };
  for (const [eventType, count] of counts) {
    const classification = classifySecurityEvent(eventType);
    buckets[classification.category].push({ eventType, count, ...classification });
  }
  for (const values of Object.values(buckets)) values.sort((a, b) => Number(b.count) - Number(a.count));
  return buckets;
}

function buildEmptyTimeline(start: Date) {
  return Array.from({ length: 48 }, (_, index) => {
    const bucketStart = new Date(start.getTime() + index * 30 * 60_000);
    return {
      startAt: bucketStart.toISOString(), startAtBrt: toBrtString(bucketStart), totalEvents: 0,
      loginFailures: 0, blocks: 0, rateLimits: 0, recaptcha: 0, incidents: 0
    };
  });
}

function accumulateTimeline(event: SecurityEventRow, start: Date, timeline: ReturnType<typeof buildEmptyTimeline>) {
  const bucket = timeline[Math.floor((event.createdAt.getTime() - start.getTime()) / (30 * 60_000))];
  if (!bucket) return;
  bucket.totalEvents += 1;
  if (event.eventType === LOGIN_FAILED) bucket.loginFailures += 1;
  if (BLOCK_TYPES.has(event.eventType)) bucket.blocks += 1;
  if (RATE_LIMIT_TYPES.has(event.eventType)) bucket.rateLimits += 1;
  if (RECAPTCHA_TYPES.has(event.eventType)) bucket.recaptcha += 1;
  if (classifySecurityEvent(event.eventType).category === "incident") bucket.incidents += 1;
}

function accumulateEvent(event: SecurityEventRow, ips: Map<string, IpAccumulator>, accounts: Map<string, AccountAccumulator>) {
  if (event.ipHash) {
    const ip = ips.get(event.ipHash) ?? {
      ipHash: event.ipHash, loginFailed: 0, recaptchaRejected: 0, csrfOrigin: 0,
      accountLocked: 0, rateLimit: 0, total: 0, firstAt: event.createdAt, lastAt: event.createdAt,
      lastUserAgent: null, failedKnownAccounts: new Set<string>(), failures: [], loginOutcomes: [], loginRateLimits: []
    };
    ip.total += 1;
    if (event.createdAt < ip.firstAt) ip.firstAt = event.createdAt;
    if (event.createdAt >= ip.lastAt) { ip.lastAt = event.createdAt; ip.lastUserAgent = event.userAgent ?? ip.lastUserAgent; }
    if (event.eventType === LOGIN_FAILED) {
      ip.loginFailed += 1;
      ip.failures.push({ at: event.createdAt, userId: event.userId });
      ip.loginOutcomes.push({ at: event.createdAt, eventType: event.eventType });
      if (event.userId) ip.failedKnownAccounts.add(event.userId);
    } else if (event.eventType === LOGIN_SUCCESS) ip.loginOutcomes.push({ at: event.createdAt, eventType: event.eventType });
    if (RECAPTCHA_REJECTION_TYPES.has(event.eventType)) ip.recaptchaRejected += 1;
    if (CSRF_ORIGIN_TYPES.has(event.eventType)) ip.csrfOrigin += 1;
    if (event.eventType === ACCOUNT_LOCKED) ip.accountLocked += 1;
    if (RATE_LIMIT_TYPES.has(event.eventType)) ip.rateLimit += 1;
    if (event.eventType === LOGIN_RATE_LIMIT) ip.loginRateLimits.push(event.createdAt);
    ips.set(event.ipHash, ip);
  }
  if (event.userId) {
    const account = accounts.get(event.userId) ?? {
      userId: event.userId, email: event.user?.email ?? null, name: event.user?.name ?? null,
      loginFailed: 0, accountLocked: 0, total: 0, firstAt: event.createdAt, lastAt: event.createdAt,
      lastUserAgent: null, failedIpHashes: new Set<string>(), failures: []
    };
    account.total += 1;
    if (event.createdAt < account.firstAt) account.firstAt = event.createdAt;
    if (event.createdAt >= account.lastAt) { account.lastAt = event.createdAt; account.lastUserAgent = event.userAgent ?? account.lastUserAgent; }
    if (event.eventType === LOGIN_FAILED) {
      account.loginFailed += 1;
      account.failures.push({ at: event.createdAt, ipHash: event.ipHash });
      if (event.ipHash) account.failedIpHashes.add(event.ipHash);
    }
    if (event.eventType === ACCOUNT_LOCKED) account.accountLocked += 1;
    accounts.set(event.userId, account);
  }
}

function buildCorrelations(ips: Map<string, IpAccumulator>, accounts: Map<string, AccountAccumulator>) {
  const correlations: SecurityCorrelation[] = [];
  for (const ip of ips.values()) {
    const multiAccount = findMultiAccountWindow(ip.failures);
    if (multiAccount) correlations.push({
      type: "IP_MULTI_ACCOUNT", severity: "high", title: "Mesmo IP tentou várias contas",
      description: `${multiAccount.count} contas conhecidas em até 3 minutos.`,
      firstSeenAt: multiAccount.first.toISOString(), lastSeenAt: multiAccount.last.toISOString(),
      ipHash: ip.ipHash, userId: null, count: multiAccount.count
    });
    const consecutive = findConsecutiveFailures(ip.loginOutcomes);
    if (consecutive && consecutive.count >= CONSECUTIVE_FAILURE_THRESHOLD) correlations.push({
      type: "IP_CONSECUTIVE_FAILURES", severity: consecutive.count >= 14 ? "critical" : "high",
      title: "Falhas consecutivas do mesmo IP",
      description: `${consecutive.count} falhas consecutivas sem login bem-sucedido do mesmo IP.`,
      firstSeenAt: consecutive.first.toISOString(), lastSeenAt: consecutive.last.toISOString(),
      ipHash: ip.ipHash, userId: null, count: consecutive.count
    });
    const rateLimited = findRateLimitAfterFailures(ip.failures, ip.loginRateLimits);
    if (rateLimited) correlations.push({
      type: "IP_FAILURES_RATE_LIMITED", severity: "high", title: "Rate limit após sequência de falhas",
      description: `${rateLimited.count} falhas registradas nos 5 minutos anteriores ao rate limit.`,
      firstSeenAt: rateLimited.first.toISOString(), lastSeenAt: rateLimited.last.toISOString(),
      ipHash: ip.ipHash, userId: null, count: rateLimited.count
    });
    if (ip.recaptchaRejected >= env.SECURITY_REPORT_RECAPTCHA_IP_THRESHOLD) correlations.push({
      type: "IP_RECAPTCHA_REPEATED", severity: "medium", title: "Rejeições repetidas de reCAPTCHA",
      description: `${ip.recaptchaRejected} rejeições registradas para o mesmo IP no dia.`,
      firstSeenAt: ip.firstAt.toISOString(), lastSeenAt: ip.lastAt.toISOString(),
      ipHash: ip.ipHash, userId: null, count: ip.recaptchaRejected
    });
  }
  for (const account of accounts.values()) {
    if (account.failedIpHashes.size >= MULTI_IP_ACCOUNT_THRESHOLD) correlations.push({
      type: "ACCOUNT_MULTI_IP", severity: "high", title: "Conta atacada por vários IPs",
      description: `${account.failedIpHashes.size} IPs diferentes falharam contra a conta no dia.`,
      firstSeenAt: account.failures[0]!.at.toISOString(), lastSeenAt: account.failures.at(-1)!.at.toISOString(),
      ipHash: null, userId: account.userId, count: account.failedIpHashes.size
    });
  }
  return correlations.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

function findMultiAccountWindow(failures: TimedIdentity[]) {
  const known = failures.filter((failure): failure is TimedIdentity & { userId: string } => Boolean(failure.userId));
  for (let left = 0; left < known.length; left += 1) {
    const accounts = new Set<string>();
    for (let right = left; right < known.length; right += 1) {
      if (known[right]!.at.getTime() - known[left]!.at.getTime() > MULTI_ACCOUNT_WINDOW_MS) break;
      accounts.add(known[right]!.userId);
      if (accounts.size >= MULTI_ACCOUNT_THRESHOLD) return { count: accounts.size, first: known[left]!.at, last: known[right]!.at };
    }
  }
  return null;
}

function findConsecutiveFailures(outcomes: TimedEvent[]) {
  let current: TimedEvent[] = [];
  let best: TimedEvent[] = [];
  for (const outcome of outcomes) {
    if (outcome.eventType === LOGIN_SUCCESS) current = [];
    else { current.push(outcome); if (current.length > best.length) best = [...current]; }
  }
  return best.length ? { count: best.length, first: best[0]!.at, last: best.at(-1)!.at } : null;
}

function findRateLimitAfterFailures(failures: TimedIdentity[], rateLimits: Date[]) {
  for (const rateLimit of rateLimits) {
    const preceding = failures.filter((failure) => {
      const delta = rateLimit.getTime() - failure.at.getTime();
      return delta >= 0 && delta <= RATE_LIMIT_WINDOW_MS;
    });
    if (preceding.length >= RATE_LIMIT_PRECEDING_FAILURES) return { count: preceding.length, first: preceding[0]!.at, last: rateLimit };
  }
  return null;
}

function buildSuspects(ips: Map<string, IpAccumulator>, accounts: Map<string, AccountAccumulator>, correlations: SecurityCorrelation[]) {
  const correlationsByIp = new Map<string, SecurityCorrelation[]>();
  const correlationsByAccount = new Map<string, SecurityCorrelation[]>();
  for (const correlation of correlations) {
    if (correlation.ipHash) correlationsByIp.set(correlation.ipHash, [...(correlationsByIp.get(correlation.ipHash) ?? []), correlation]);
    if (correlation.userId) correlationsByAccount.set(correlation.userId, [...(correlationsByAccount.get(correlation.userId) ?? []), correlation]);
  }
  const byIp = [...ips.values()].map((ip) => {
    const reasons: SuspectReason[] = [];
    if (ip.loginFailed >= env.SECURITY_REPORT_IP_FAILURE_THRESHOLD) reasons.push({ code: "IP_LOGIN_FAILURES", label: "Múltiplas falhas de login do mesmo IP", count: ip.loginFailed });
    if (ip.recaptchaRejected >= env.SECURITY_REPORT_RECAPTCHA_IP_THRESHOLD) reasons.push({ code: "IP_RECAPTCHA_REJECTIONS", label: "Rejeições repetidas de reCAPTCHA", count: ip.recaptchaRejected });
    if (ip.csrfOrigin > 0) reasons.push({ code: "IP_CSRF_OR_ORIGIN", label: "Falhas de CSRF/origem", count: ip.csrfOrigin });
    for (const correlation of correlationsByIp.get(ip.ipHash) ?? []) reasons.push({ code: correlation.type, label: correlation.title, count: correlation.count });
    const risk = calculateIpRisk({ loginFailures: ip.loginFailed, distinctKnownAccounts: ip.failedKnownAccounts.size, accountLocks: ip.accountLocked, rateLimits: ip.rateLimit, recaptchaRejections: ip.recaptchaRejected, csrfOriginFailures: ip.csrfOrigin });
    return { ip, reasons, risk };
  }).filter((entry) => entry.reasons.length > 0)
    .sort((a, b) => b.risk.score - a.risk.score || b.ip.loginFailed - a.ip.loginFailed)
    .map(({ ip, reasons, risk }) => ({
      ipHash: ip.ipHash, userAgent: ip.lastUserAgent, loginFailedCount: ip.loginFailed,
      recaptchaRejectedCount: ip.recaptchaRejected, csrfOrOriginCount: ip.csrfOrigin,
      accountLockedCount: ip.accountLocked, rateLimitCount: ip.rateLimit,
      distinctKnownAccounts: ip.failedKnownAccounts.size, totalEvents: ip.total,
      firstSeenAt: ip.firstAt.toISOString(), lastSeenAt: ip.lastAt.toISOString(),
      severity: risk.severity, riskScore: risk.score, reasons
    }));
  const byAccount = [...accounts.values()].map((account) => {
    const reasons: SuspectReason[] = [];
    if (account.loginFailed >= env.SECURITY_REPORT_ACCOUNT_FAILURE_THRESHOLD) reasons.push({ code: "ACCOUNT_LOGIN_FAILURES", label: "Falhas de login repetidas na mesma conta", count: account.loginFailed });
    if (account.accountLocked > 0) reasons.push({ code: "ACCOUNT_LOCKED", label: "Conta bloqueada por tentativas de login", count: account.accountLocked });
    for (const correlation of correlationsByAccount.get(account.userId) ?? []) reasons.push({ code: correlation.type, label: correlation.title, count: correlation.count });
    const risk = calculateAccountRisk({ loginFailures: account.loginFailed, distinctIpHashes: account.failedIpHashes.size, accountLocks: account.accountLocked });
    return { account, reasons, risk };
  }).filter((entry) => entry.reasons.length > 0)
    .sort((a, b) => b.risk.score - a.risk.score || b.account.loginFailed - a.account.loginFailed)
    .map(({ account, reasons, risk }) => ({
      userId: account.userId, email: account.email, name: account.name,
      userAgent: account.lastUserAgent, loginFailedCount: account.loginFailed,
      accountLockedCount: account.accountLocked, distinctIpHashes: account.failedIpHashes.size,
      totalEvents: account.total, firstSeenAt: account.firstAt.toISOString(),
      lastSeenAt: account.lastAt.toISOString(), severity: risk.severity, riskScore: risk.score, reasons
    }));
  return { byIp, byAccount };
}

function buildDailyRisk(ips: Map<string, IpAccumulator>, accounts: Map<string, AccountAccumulator>, correlations: SecurityCorrelation[]) {
  const signals: Partial<Record<RiskFactorCode, number>> = {
    REPEATED_IP_FAILURES: [...ips.values()].filter((ip) => ip.loginFailed >= env.SECURITY_REPORT_IP_FAILURE_THRESHOLD).length,
    ACCOUNT_LOCKED: [...accounts.values()].filter((account) => account.accountLocked > 0).length,
    RATE_LIMIT_TRIGGERED: [...ips.values()].reduce((sum, ip) => sum + ip.rateLimit, 0),
    CSRF_ORIGIN_FAILURE: [...ips.values()].reduce((sum, ip) => sum + ip.csrfOrigin, 0)
  };
  const correlationFactors: Record<string, RiskFactorCode> = {
    IP_MULTI_ACCOUNT: "MULTI_ACCOUNT_IP", ACCOUNT_MULTI_IP: "MULTI_IP_ACCOUNT",
    IP_CONSECUTIVE_FAILURES: "CONSECUTIVE_FAILURES", IP_RECAPTCHA_REPEATED: "REPEATED_RECAPTCHA"
  };
  for (const correlation of correlations) {
    const code = correlationFactors[correlation.type];
    if (code) signals[code] = (signals[code] ?? 0) + 1;
  }
  return calculateDailyRisk(signals);
}

function buildRecommendations(correlations: SecurityCorrelation[]) {
  return correlations.slice(0, 20).map((correlation, index) => ({
    id: `${correlation.type}-${index + 1}`,
    type: correlation.ipHash ? "review_ip_events" : "review_account_events",
    title: correlation.ipHash ? "Revisar eventos deste IP" : "Revisar tentativas contra esta conta",
    description: correlation.description, severity: correlation.severity,
    ipHash: correlation.ipHash, userId: correlation.userId, count: correlation.count
  }));
}

function buildSuccessfulLogins(successful: SecurityEventRow[], total: number) {
  return {
    total, limit: SUCCESSFUL_LOGINS_LIMIT, truncated: total > SUCCESSFUL_LOGINS_LIMIT,
    items: successful.map((event) => ({
      at: event.createdAt.toISOString(), atBrt: toBrtString(event.createdAt),
      email: event.user?.email ?? null, name: event.user?.name ?? null,
      ipHash: event.ipHash, userAgent: event.userAgent
    }))
  };
}

export function sanitizeSecurityMetadata(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const source = metadata as Record<string, unknown>;
  const safe: Record<string, unknown> = {};
  if (typeof source.code === "string") safe.code = source.code.slice(0, 100);
  if (typeof source.reason === "string") safe.reason = source.reason.slice(0, 200);
  if (typeof source.reasonCode === "string") safe.reasonCode = source.reasonCode.slice(0, 100);
  if (typeof source.locked === "boolean") safe.locked = source.locked;
  if (typeof source.purpose === "string") safe.purpose = source.purpose.slice(0, 100);
  if (typeof source.score === "number" && Number.isFinite(source.score)) safe.score = source.score;
  if (typeof source.requiredScore === "number" && Number.isFinite(source.requiredScore)) safe.requiredScore = source.requiredScore;
  if (typeof source.action === "string") safe.action = source.action.slice(0, 100);
  if (typeof source.expectedAction === "string") safe.expectedAction = source.expectedAction.slice(0, 100);
  if (typeof source.hostnameValid === "boolean") safe.hostnameValid = source.hostnameValid;
  if (typeof source.actionValid === "boolean") safe.actionValid = source.actionValid;
  if (typeof source.scoreValid === "boolean") safe.scoreValid = source.scoreValid;
  if (typeof source.timestampValid === "boolean") safe.timestampValid = source.timestampValid;
  if (Array.isArray(source.errorCodes)) safe.errorCodes = source.errorCodes
    .filter((item): item is string => typeof item === "string").slice(0, 20).map((item) => item.slice(0, 100));
  const origin = sanitizeUrlMetadata(source.origin);
  const referer = sanitizeUrlMetadata(source.referer);
  if (origin !== undefined) safe.origin = origin;
  if (referer !== undefined) safe.referer = referer;
  if (typeof source.method === "string") safe.method = source.method.slice(0, 10);
  const path = sanitizePathMetadata(source.path);
  if (path !== undefined) safe.path = path;
  return Object.keys(safe).length ? safe : null;
}

// Mantem apenas o path (sem query string/hash), evitando vazar tokens ou
// parametros sensiveis que porventura estejam na URL da requisicao.
function sanitizePathMetadata(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  return value.split(/[?#]/)[0]?.slice(0, 300);
}

function sanitizeUrlMetadata(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}${url.pathname}`.slice(0, 500);
  } catch { return undefined; }
}

function toSafeEvent(event: SecurityEventRow) {
  const classification = classifySecurityEvent(event.eventType);
  return {
    id: event.id, createdAt: event.createdAt.toISOString(), createdAtBrt: toBrtString(event.createdAt),
    eventType: event.eventType, ...classification, ipHash: event.ipHash,
    user: event.userId ? { id: event.userId, email: event.user?.email ?? null, name: event.user?.name ?? null } : null,
    userAgent: event.userAgent, sanitizedMetadata: sanitizeSecurityMetadata(event.metadata)
  };
}

function parseEventsQuery(query: Record<string, unknown>) {
  const date = stringParam(query, "date");
  if (!date) throw new AppError(400, "BAD_REQUEST", "Parametro date e obrigatorio (YYYY-MM-DD).");
  const range = parseBrtDayRange(date);
  const page = positiveInteger(query.page, 1, "page");
  const pageSize = positiveInteger(query.pageSize, EVENTS_DEFAULT_PAGE_SIZE, "pageSize");
  if (page > 10_000) throw new AppError(400, "BAD_REQUEST", "page deve ser no maximo 10000.");
  if (pageSize > EVENTS_MAX_PAGE_SIZE) throw new AppError(400, "BAD_REQUEST", `pageSize deve ser no maximo ${EVENTS_MAX_PAGE_SIZE}.`);
  const group = stringParam(query, "group");
  if (group && !isKnownSecurityGroup(group)) throw new AppError(400, "BAD_REQUEST", "Grupo de evento invalido.");
  const severityValue = stringParam(query, "severity");
  if (severityValue && !isSecuritySeverity(severityValue)) throw new AppError(400, "BAD_REQUEST", "Severidade invalida.");
  const severity = severityValue as SecuritySeverity | undefined;
  const emailValue = stringParam(query, "email");
  const email = emailValue ? normalizeEmail(emailValue) : undefined;
  const userId = stringParam(query, "userId");
  if (userId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) throw new AppError(400, "BAD_REQUEST", "userId invalido.");
  const ipHash = stringParam(query, "ipHash");
  if (ipHash && !/^[0-9a-f]{64}$/i.test(ipHash)) throw new AppError(400, "BAD_REQUEST", "ipHash invalido.");
  const eventType = stringParam(query, "eventType");
  if (eventType && !/^[A-Z0-9_]{1,100}$/.test(eventType)) throw new AppError(400, "BAD_REQUEST", "eventType invalido.");
  const startTime = stringParam(query, "startTime");
  const endTime = stringParam(query, "endTime");
  const start = startTime ? timeWithinDay(date, startTime, false) : range.start;
  const end = endTime ? timeWithinDay(date, endTime, true) : range.end;
  if (start >= end || start < range.start || end > range.end) throw new AppError(400, "BAD_REQUEST", "Intervalo de horario invalido.");
  return { date, start, end, page, pageSize, group, severity, email, userId, ipHash: ipHash?.toLowerCase(), eventType, startTime, endTime };
}

export async function getLiveSecurityEvents(query: Record<string, unknown> = {}) {
  const sinceRaw = typeof query.since === "string" ? query.since : undefined;
  const afterId = typeof query.afterId === "string" && query.afterId.trim() ? query.afterId.trim() : undefined;
  const since = sinceRaw ? new Date(sinceRaw) : undefined;
  if (sinceRaw && (!since || Number.isNaN(since.getTime()))) {
    throw new AppError(400, "BAD_REQUEST", "Parametro since invalido.");
  }
  const rawLimit = Number(query.limit ?? 50);
  const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
  const rows = await securityReportRepository.findLiveEvents({ since, afterId, take: limit });
  const last = rows.at(-1);
  return {
    items: rows.map(toSafeEvent),
    nextSince: rows.reduce<string | null>((latest, row) => {
      const value = row.createdAt.toISOString();
      return !latest || value > latest ? value : latest;
    }, since?.toISOString() ?? null),
    nextId: last?.id ?? afterId ?? null
  };
}

function stringParam(query: Record<string, unknown>, key: string) {
  const value = query[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveInteger(value: unknown, fallback: number, field: string) {
  if (value === undefined) return fallback;
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new AppError(400, "BAD_REQUEST", `${field} invalido.`);
  return parsed;
}

function timeWithinDay(date: string, time: string, allowEndOfDay: boolean) {
  if (allowEndOfDay && time === "24:00") return parseBrtDayRange(date).end;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) throw new AppError(400, "BAD_REQUEST", "Horario invalido (esperado HH:mm).");
  const start = parseBrtDayRange(date).start;
  return new Date(start.getTime() + (Number(match[1]) * 60 + Number(match[2])) * 60_000);
}

function resolveEventTypeFilter(filters: { eventType?: string; group?: string; severity?: SecuritySeverity }) {
  if (filters.eventType) {
    const classification = classifySecurityEvent(filters.eventType);
    const matchesGroup = !filters.group || classification.group === filters.group;
    const matchesSeverity = !filters.severity || classification.severity === filters.severity;
    return matchesGroup && matchesSeverity
      ? { includedEventTypes: [filters.eventType], noMatches: false }
      : { noMatches: true };
  }

  let included: string[] | undefined;
  let excluded: string[] | undefined;
  const intersect = (types: string[]) => { included = included ? included.filter((type) => types.includes(type)) : types; };
  if (filters.group) {
    const groupTypes = eventTypesForGroup(filters.group);
    if (groupTypes.eventTypes) intersect(groupTypes.eventTypes);
    if (groupTypes.excludedEventTypes) excluded = groupTypes.excludedEventTypes;
  }
  if (filters.severity) {
    if (filters.severity === "low" && !included) {
      excluded = [...new Set([
        ...(excluded ?? []),
        ...SECURITY_EVENT_TYPES.filter((type) => classifySecurityEvent(type).severity !== "low")
      ])];
    }
    else intersect(eventTypesForSeverity(filters.severity));
  }
  if (included && excluded) included = included.filter((type) => !excluded!.includes(type));
  return {
    ...(included ? { includedEventTypes: included } : {}),
    ...(!included && excluded ? { excludedEventTypes: excluded } : {}),
    noMatches: included?.length === 0
  };
}
