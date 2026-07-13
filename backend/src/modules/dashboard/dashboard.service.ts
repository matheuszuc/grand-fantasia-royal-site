import { sessionCookieName } from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { authCookieSchema } from "../auth/auth.schemas.js";
import { asaasPixService } from "../payments/providers/asaas-pix.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { dashboardRepository, type SafeActivityType } from "./dashboard.repository.js";

type RequestInfo = {
  ip?: string;
  userAgent?: string;
};

type DashboardUser = NonNullable<
  Awaited<ReturnType<typeof dashboardRepository.findSafeUserById>>
>;

const activityLabels: Record<SafeActivityType, string> = {
  ACCOUNT_CREATED: "Conta criada",
  EMAIL_VERIFIED: "E-mail verificado",
  PASSWORD_RESET_SUCCESS: "Senha redefinida",
  REGISTER_CREATED: "Conta criada"
};

function isBlockedUserStatus(status: string) {
  return status === "suspended" || status === "deleted";
}

function getStatusLabel(status: string) {
  if (status === "active") {
    return "Conta ativa";
  }

  if (status === "pending_verification") {
    return "Aguardando verificação";
  }

  return "Conta com restrição";
}

function toDashboardUser(user: DashboardUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt),
    emailVerifiedAt: user.emailVerifiedAt,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt
  };
}

function buildFallbackActivity(user: DashboardUser) {
  return [
    {
      type: "ACCOUNT_CREATED",
      label: "Conta criada",
      createdAt: user.createdAt
    }
  ];
}

export class DashboardService {
  async getCurrentUserDashboard(
    cookies: Record<string, string | undefined>,
    requestInfo: RequestInfo = {}
  ) {
    const parsedCookie = authCookieSchema.safeParse({
      sessionToken: cookies[sessionCookieName]
    });

    if (!parsedCookie.success) {
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    const session = await sessionsService.findValidSession(parsedCookie.data.sessionToken);

    if (!session) {
      await securityEventsService.record({
        eventType: "INVALID_SESSION",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "session_not_found"
        }
      });
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    if (isBlockedUserStatus(session.user.status)) {
      await securityEventsService.record({
        userId: session.user.id,
        eventType: "INVALID_SESSION",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "blocked_status"
        }
      });
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    const [user, safeActivity] = await Promise.all([
      dashboardRepository.findSafeUserById(session.user.id),
      dashboardRepository.findSafeActivityByUserId(session.user.id)
    ]);

    if (!user) {
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    if (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "DASHBOARD_BLOCKED_EMAIL_NOT_VERIFIED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw new AppError(403, "EMAIL_NOT_VERIFIED", "Confirme seu e-mail para continuar.");
    }

    await sessionsService.touch(session.id);

    const activity = safeActivity.length
      ? safeActivity.map((event) => ({
          type:
            event.eventType === "REGISTER_CREATED"
              ? "ACCOUNT_CREATED"
              : event.eventType,
          label: activityLabels[event.eventType as SafeActivityType],
          createdAt: event.createdAt
        }))
      : buildFallbackActivity(user);
    const apSummary = await dashboardRepository.getUserApSummary(session.user.id);

    return {
      user: toDashboardUser(user),
      account: {
        createdAt: user.createdAt,
        statusLabel: getStatusLabel(user.status),
        emailStatusLabel: user.emailVerifiedAt ? "Verificado" : "Não verificado"
      },
      features: {
        shopEnabled: true,
        rewardsEnabled: true,
        gameIntegrationEnabled: false,
        paymentsEnabled: asaasPixService.isEnabled()
      },
      balances: apSummary,
      activity
    };
  }

  // Faturamento mensal (ferramenta externa). Soma pedidos pagos (paid/fulfilled, BRL) cujo
  // paidAt cai no mes/ano informado. O corte do mes e em BRT (America/Sao_Paulo, UTC-3 fixo
  // desde o fim do horario de verao em 2019): inicio do mes BRT = dia 1 00:00 BRT = 03:00
  // UTC. Valores em centavos (int), sem perda de precisao. byPackage ordenado por receita.
  async getMonthlyRevenue(month: number, year: number) {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new AppError(400, "BAD_REQUEST", "Parametro month invalido (esperado 1-12).");
    }

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new AppError(400, "BAD_REQUEST", "Parametro year invalido.");
    }

    // UTC-3: para obter 00:00 BRT somamos 3h ao construir o instante em UTC.
    const start = new Date(Date.UTC(year, month - 1, 1, 3, 0, 0));
    const end = new Date(Date.UTC(year, month, 1, 3, 0, 0));

    const { totals, byPackage } = await dashboardRepository.getMonthlyRevenue(start, end);

    return {
      month,
      year,
      totalRevenue: totals._sum.amountCents ?? 0,
      orderCount: totals._count._all,
      byPackage: byPackage.map((row) => ({
        packageCode: row.packageCode,
        packageName: row.packageName,
        quantity: row._count._all,
        revenue: row._sum.amountCents ?? 0
      }))
    };
  }
}

export const dashboardService = new DashboardService();
