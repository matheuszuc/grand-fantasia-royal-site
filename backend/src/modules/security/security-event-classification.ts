export type SecuritySeverity = "low" | "medium" | "high" | "critical";
export type SecurityActivityCategory = "normal" | "protection" | "incident";

export type SecurityEventClassification = {
  group: string;
  category: SecurityActivityCategory;
  label: string;
  severity: SecuritySeverity;
};

const DEFINITIONS: Record<string, SecurityEventClassification> = {
  LOGIN_SUCCESS: { group: "Login", category: "normal", label: "Login bem-sucedido", severity: "low" },
  LOGIN_FAILED: { group: "Login", category: "incident", label: "Falha de login", severity: "low" },
  LOGOUT: { group: "Login", category: "normal", label: "Logout", severity: "low" },
  INVALID_SESSION: { group: "Login", category: "incident", label: "Sessão inválida", severity: "low" },
  LOGIN_BLOCKED_ACCOUNT_LOCKED: { group: "Bloqueios de acesso", category: "protection", label: "Login bloqueado: conta travada", severity: "high" },
  LOGIN_BLOCKED_EMAIL_NOT_VERIFIED: { group: "Bloqueios de acesso", category: "protection", label: "Login bloqueado: e-mail não verificado", severity: "low" },
  LOGIN_REJECTED_RECAPTCHA: { group: "reCAPTCHA", category: "protection", label: "Login rejeitado pelo reCAPTCHA", severity: "medium" },
  REGISTER_REJECTED_RECAPTCHA: { group: "reCAPTCHA", category: "protection", label: "Registro rejeitado pelo reCAPTCHA", severity: "medium" },
  FORGOT_PASSWORD_REJECTED_RECAPTCHA: { group: "reCAPTCHA", category: "protection", label: "Recuperação de senha rejeitada pelo reCAPTCHA", severity: "medium" },
  RECAPTCHA_FALLBACK_RATE_LIMITED: { group: "reCAPTCHA", category: "protection", label: "Fallback reCAPTCHA limitado", severity: "medium" },
  RECAPTCHA_FALLBACK_ISSUED: { group: "reCAPTCHA", category: "normal", label: "Fallback reCAPTCHA emitido", severity: "low" },
  RECAPTCHA_FALLBACK_VERIFIED: { group: "reCAPTCHA", category: "normal", label: "Fallback reCAPTCHA verificado", severity: "low" },
  RECAPTCHA_FALLBACK_FAILED: { group: "reCAPTCHA", category: "protection", label: "Fallback reCAPTCHA falhou", severity: "medium" },
  LOGIN_BLOCKED_RATE_LIMIT: { group: "Rate limit", category: "protection", label: "Login bloqueado por rate limit", severity: "medium" },
  REGISTER_BLOCKED_RATE_LIMIT: { group: "Rate limit", category: "protection", label: "Registro bloqueado por rate limit", severity: "medium" },
  ADMIN_WRITE_BLOCKED_RATE_LIMIT: { group: "Rate limit", category: "protection", label: "Escrita administrativa limitada", severity: "high" },
  ADMIN_READ_BLOCKED_RATE_LIMIT: { group: "Rate limit", category: "protection", label: "Leitura administrativa limitada", severity: "medium" },
  ACCOUNT_MIGRATION_BLOCKED_RATE_LIMIT: { group: "Rate limit", category: "protection", label: "Migração de conta limitada", severity: "medium" },
  CSRF_FAILED: { group: "CSRF / Origem", category: "protection", label: "Validação CSRF falhou", severity: "high" },
  FORBIDDEN_ORIGIN: { group: "CSRF / Origem", category: "protection", label: "Origem não permitida", severity: "high" },
  REGISTER_CREATED: { group: "Registro & e-mail", category: "normal", label: "Registro criado", severity: "low" },
  REGISTER_CREATED_WITHOUT_GAME_ACCOUNT: { group: "Registro & e-mail", category: "normal", label: "Registro criado sem conta de jogo", severity: "low" },
  REGISTER_GAME_ACCOUNT_CREATE_ATTEMPT: { group: "Registro & e-mail", category: "normal", label: "Criação de conta de jogo iniciada", severity: "low" },
  REGISTER_GAME_ACCOUNT_CREATE_FAILED: { group: "Registro & e-mail", category: "incident", label: "Criação de conta de jogo falhou", severity: "medium" },
  REGISTER_GAME_ACCOUNT_CREATED: { group: "Registro & e-mail", category: "normal", label: "Conta de jogo criada", severity: "low" },
  REGISTER_GF_ACCOUNT_CREATED_PENDING_FALLBACK: { group: "Registro & e-mail", category: "normal", label: "Conta criada com fallback pendente", severity: "low" },
  EMAIL_VERIFY_REQUESTED: { group: "Registro & e-mail", category: "normal", label: "Verificação de e-mail solicitada", severity: "low" },
  EMAIL_VERIFY_FAILED: { group: "Registro & e-mail", category: "incident", label: "Verificação de e-mail falhou", severity: "low" },
  EMAIL_VERIFIED: { group: "Registro & e-mail", category: "normal", label: "E-mail verificado", severity: "low" },
  EMAIL_VERIFY_CODE_FAILED: { group: "Registro & e-mail", category: "incident", label: "Código de e-mail inválido", severity: "low" },
  EMAIL_VERIFIED_CODE: { group: "Registro & e-mail", category: "normal", label: "E-mail verificado por código", severity: "low" },
  SENSITIVE_ACTION_BLOCKED_EMAIL_NOT_VERIFIED: { group: "Registro & e-mail", category: "protection", label: "Ação sensível bloqueada", severity: "medium" },
  DASHBOARD_BLOCKED_EMAIL_NOT_VERIFIED: { group: "Registro & e-mail", category: "protection", label: "Dashboard bloqueado: e-mail não verificado", severity: "low" },
  PASSWORD_RESET_REQUESTED: { group: "Senha", category: "normal", label: "Redefinição de senha solicitada", severity: "low" },
  PASSWORD_RESET_FAILED: { group: "Senha", category: "incident", label: "Redefinição de senha falhou", severity: "medium" },
  PASSWORD_RESET_SUCCESS: { group: "Senha", category: "normal", label: "Senha redefinida", severity: "low" },
  SESSIONS_REVOKED_PASSWORD_RESET: { group: "Senha", category: "normal", label: "Sessões revogadas após redefinição", severity: "low" },
  PASSWORD_SYNC_SUCCEEDED: { group: "Senha", category: "normal", label: "Senha sincronizada", severity: "low" },
  PASSWORD_SYNC_FAILED: { group: "Senha", category: "incident", label: "Sincronização de senha falhou", severity: "medium" },
  ADMIN_EMAIL_CHANGED: { group: "Transferência de conta", category: "normal", label: "E-mail trocado pelo admin", severity: "medium" },
  ADMIN_EMAIL_CHANGE_FAILED: { group: "Transferência de conta", category: "incident", label: "Troca de e-mail pelo admin falhou", severity: "medium" },
  ADMIN_EMAIL_CHANGE_NOTIFY_FAILED: { group: "Transferência de conta", category: "incident", label: "Aviso da troca de e-mail não enviado", severity: "high" },
  ADMIN_EMAIL_CHANGE_ROLLBACK_FAILED: { group: "Transferência de conta", category: "incident", label: "Troca de e-mail: senha do jogo não restaurada (ação manual)", severity: "critical" },
  ADMIN_PASSWORD_RESET_LINK_RESENT: { group: "Transferência de conta", category: "normal", label: "Link de redefinição reenviado pelo admin", severity: "low" },
  DISCORD_UNLINKED_BY_EMAIL_CHANGE: { group: "Transferência de conta", category: "normal", label: "Discord desvinculado pela troca de e-mail", severity: "low" }
};

export const SECURITY_GROUP_ORDER = [
  "Login",
  "Bloqueios de acesso",
  "reCAPTCHA",
  "Rate limit",
  "CSRF / Origem",
  "Registro & e-mail",
  "Senha",
  "Transferência de conta",
  "Outros"
] as const;

export function classifySecurityEvent(eventType: string): SecurityEventClassification {
  return DEFINITIONS[eventType] ?? {
    group: "Outros",
    category: "normal",
    label: eventType,
    severity: "low"
  };
}

export function eventTypesForGroup(group: string) {
  if (group === "Outros") {
    return { excludedEventTypes: Object.keys(DEFINITIONS) };
  }

  return {
    eventTypes: Object.entries(DEFINITIONS)
      .filter(([, definition]) => definition.group === group)
      .map(([eventType]) => eventType)
  };
}

export function eventTypesForSeverity(severity: SecuritySeverity) {
  return Object.entries(DEFINITIONS)
    .filter(([, definition]) => definition.severity === severity)
    .map(([eventType]) => eventType);
}

export function isKnownSecurityGroup(group: string) {
  return SECURITY_GROUP_ORDER.includes(group as (typeof SECURITY_GROUP_ORDER)[number]);
}

export function isSecuritySeverity(value: string): value is SecuritySeverity {
  return ["low", "medium", "high", "critical"].includes(value);
}

export const SECURITY_EVENT_TYPES = Object.freeze(Object.keys(DEFINITIONS));
