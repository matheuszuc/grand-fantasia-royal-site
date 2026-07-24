import { X509Certificate } from "node:crypto";
import { constants as fsConstants, accessSync, readFileSync } from "node:fs";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";

export type PaymentHealthStatus = "OK" | "ATTENTION" | "NOT_CONFIGURED" | "UNAVAILABLE" | "ERROR";

type PaymentHealthConfig = Pick<typeof env,
  | "NODE_ENV"
  | "PAYMENT_PROVIDER"
  | "ASAAS_ACCESS_TOKEN"
  | "ASAAS_ENV"
  | "ASAAS_WEBHOOK_TOKEN"
  | "INTER_CLIENT_ID"
  | "INTER_CLIENT_SECRET"
  | "INTER_CERT_PATH"
  | "INTER_KEY_PATH"
  | "INTER_PIX_KEY"
  | "INTER_BASE_URL"
  | "INTER_WEBHOOK_URL"
  | "INTER_WEBHOOK_SECRET"
>;

type FileInspection = {
  configured: boolean;
  readable: boolean;
  validUntil: string | null;
  expired: boolean;
};

type HealthMetrics = {
  pendingPayments: number;
  recentFailures: number;
  lastChargeAt: Date | null;
  lastWebhookAt: Date | null;
  lastPaidAt: Date | null;
  recentProviders: Array<{ provider: string; count: number }>;
  interLastChargeAt: Date | null;
  interLastReconciliationAt: Date | null;
  interLastFailureAt: Date | null;
};

export function inspectCertificate(path?: string): FileInspection {
  if (!path) return { configured: false, readable: false, validUntil: null, expired: false };
  try {
    accessSync(path, fsConstants.R_OK);
    const certificate = new X509Certificate(readFileSync(path));
    const validUntil = new Date(certificate.validTo);
    const validDate = !Number.isNaN(validUntil.getTime());
    return {
      configured: true,
      readable: validDate,
      validUntil: validDate ? validUntil.toISOString() : null,
      expired: validDate && validUntil.getTime() <= Date.now()
    };
  } catch {
    return { configured: true, readable: false, validUntil: null, expired: false };
  }
}

export function inspectPrivateKey(path?: string): FileInspection {
  if (!path) return { configured: false, readable: false, validUntil: null, expired: false };
  try {
    accessSync(path, fsConstants.R_OK);
    return { configured: true, readable: true, validUntil: null, expired: false };
  } catch {
    return { configured: true, readable: false, validUntil: null, expired: false };
  }
}

function configurationStatus(configured: boolean, valid = configured): PaymentHealthStatus {
  if (!configured) return "NOT_CONFIGURED";
  return valid ? "OK" : "ERROR";
}

export function buildPaymentHealth(config: PaymentHealthConfig, metrics: HealthMetrics) {
  const activeProvider = config.PAYMENT_PROVIDER === "inter" ? "INTER" : "ASAAS";
  const certificate = inspectCertificate(config.INTER_CERT_PATH);
  const privateKey = inspectPrivateKey(config.INTER_KEY_PATH);
  const oauthConfigured = Boolean(config.INTER_CLIENT_ID && config.INTER_CLIENT_SECRET);
  const webhookConfigured = Boolean(config.INTER_WEBHOOK_URL && config.INTER_WEBHOOK_SECRET);
  const interConfigured = Boolean(
    oauthConfigured && certificate.readable && !certificate.expired && privateKey.readable &&
    config.INTER_PIX_KEY && webhookConfigured
  );
  const asaasConfigured = Boolean(config.ASAAS_ACCESS_TOKEN && config.ASAAS_WEBHOOK_TOKEN);
  const activeConfigured = activeProvider === "ASAAS" ? asaasConfigured : interConfigured;

  let overallStatus: PaymentHealthStatus;
  if (!activeConfigured) overallStatus = "ERROR";
  else if (metrics.recentFailures > 0 || !metrics.lastWebhookAt) overallStatus = "ATTENTION";
  else overallStatus = "OK";

  let interOverallStatus: PaymentHealthStatus = "NOT_CONFIGURED";
  if (activeProvider === "INTER") {
    interOverallStatus = interConfigured
      ? (metrics.recentFailures > 0 ? "ATTENTION" : "OK")
      : "ERROR";
  }

  const webhookStatus: PaymentHealthStatus = !webhookConfigured
    ? "NOT_CONFIGURED"
    : activeProvider === "INTER" && !metrics.lastWebhookAt
      ? "ATTENTION"
      : "OK";
  const reconciliationStatus: PaymentHealthStatus = activeProvider !== "INTER"
    ? "NOT_CONFIGURED"
    : !interConfigured
      ? "ERROR"
      : metrics.interLastReconciliationAt
        ? "OK"
        : "ATTENTION";

  return {
    activeProvider,
    environment: activeProvider === "ASAAS"
      ? config.ASAAS_ENV
      : (/sandbox|uatinter/i.test(config.INTER_BASE_URL) ? "sandbox" : config.NODE_ENV),
    overallStatus,
    updatedAt: new Date().toISOString(),
    inter: {
      configured: interConfigured,
      overallStatus: interOverallStatus,
      oauthStatus: configurationStatus(oauthConfigured),
      certificateStatus: configurationStatus(certificate.configured, certificate.readable && !certificate.expired),
      privateKeyStatus: configurationStatus(privateKey.configured, privateKey.readable),
      webhookStatus,
      reconciliationStatus,
      lastAuthenticationAt: null,
      certificateValidUntil: certificate.validUntil,
      lastChargeAt: metrics.interLastChargeAt?.toISOString() ?? null,
      lastReconciliationAt: metrics.interLastReconciliationAt?.toISOString() ?? null,
      lastFailureAt: metrics.interLastFailureAt?.toISOString() ?? null
    },
    metrics: {
      pendingPayments: metrics.pendingPayments,
      recentFailures: metrics.recentFailures,
      lastChargeAt: metrics.lastChargeAt?.toISOString() ?? null,
      lastWebhookAt: metrics.lastWebhookAt?.toISOString() ?? null,
      lastPaidAt: metrics.lastPaidAt?.toISOString() ?? null,
      recentProviders: metrics.recentProviders
    }
  };
}

export async function getPaymentHealth() {
  const now = new Date();
  const failureCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const providerCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    pendingPayments,
    recentFailures,
    lastCharge,
    lastWebhook,
    lastPaid,
    recentPayments,
    interLastCharge,
    interLastReconciliation,
    interLastFailure
  ] = await Promise.all([
    prisma.payment.count({ where: { status: "pending" } }),
    prisma.payment.count({
      where: {
        OR: [
          { failedAt: { gte: failureCutoff } },
          { status: "failed", updatedAt: { gte: failureCutoff } }
        ]
      }
    }),
    prisma.payment.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.paymentAuditLog.findFirst({
      where: { actorType: "webhook" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true }
    }),
    prisma.payment.findFirst({
      where: { approvedAt: { not: null } },
      orderBy: { approvedAt: "desc" },
      select: { approvedAt: true }
    }),
    prisma.payment.findMany({
      where: { createdAt: { gte: providerCutoff } },
      select: { provider: true }
    }),
    prisma.payment.findFirst({
      where: { provider: "inter" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true }
    }),
    prisma.paymentAuditLog.findFirst({
      where: { eventType: { contains: "RECONCILIATION", mode: "insensitive" } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true }
    }),
    prisma.payment.findFirst({
      where: { provider: "inter", failedAt: { not: null } },
      orderBy: { failedAt: "desc" },
      select: { failedAt: true }
    })
  ]);

  const providerCounts = new Map<string, number>();
  for (const payment of recentPayments) {
    const provider = payment.provider.toUpperCase();
    providerCounts.set(provider, (providerCounts.get(provider) ?? 0) + 1);
  }

  return buildPaymentHealth(env, {
    pendingPayments,
    recentFailures,
    lastChargeAt: lastCharge?.createdAt ?? null,
    lastWebhookAt: lastWebhook?.createdAt ?? null,
    lastPaidAt: lastPaid?.approvedAt ?? null,
    recentProviders: [...providerCounts.entries()].map(([provider, count]) => ({ provider, count })),
    interLastChargeAt: interLastCharge?.createdAt ?? null,
    interLastReconciliationAt: interLastReconciliation?.createdAt ?? null,
    interLastFailureAt: interLastFailure?.failedAt ?? null
  });
}
