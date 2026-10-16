const DEFAULT_API_URL = 'http://localhost:3333'
export const DEFAULT_API_TIMEOUT_MS = 20_000
const FALLBACK_ERROR_MESSAGE = 'Não foi possível concluir a ação. Tente novamente.'

type BackendErrorPayload = {
  error?: {
    code?: string
    message?: string
  }
}

type ApiRequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown
  // Quando true, busca um token CSRF em POST /auth/csrf e o envia no header
  // X-CSRF-Token. Use em mutações autenticadas (criar pedido, resgatar escala).
  csrf?: boolean
  // Substitui o timeout padrao de 20 s. Use em chamadas que podem
  // depender de um provedor externo lento (ex: criar pedido -> Pix na Woovi) para o
  // frontend nunca ficar preso "Gerando Pix..." indefinidamente. O valor deve ser
  // FOLGADAMENTE maior que o pior caso do backend, senão abortamos um pedido que o
  // servidor ainda está criando e o usuário acaba gerando pedidos duplicados.
  timeoutMs?: number
}

const TIMEOUT_ERROR_MESSAGE =
  'A operação demorou mais que o esperado. Verifique sua conexão e tente novamente.'

// Erro dedicado para timeout/cancelamento, para a UI diferenciar de falhas de rede.
export class ApiTimeoutError extends Error {
  constructor(message: string = TIMEOUT_ERROR_MESSAGE) {
    super(message)
    this.name = 'ApiTimeoutError'
  }
}

const friendlyMessagesByCode: Record<string, string> = {
  BAD_REQUEST: 'Dados inválidos. Revise as informações e tente novamente.',
  CONFLICT: 'Não foi possível criar a conta com os dados informados.',
  CSRF_FAILED: 'Não foi possível concluir a ação. Atualize a página e tente novamente.',
  CURRENT_PASSWORD_INVALID: 'A senha atual está incorreta.',
  GAME_ACCOUNT_NOT_LINKED: 'Sua conta do site não está vinculada ao jogo. Contate o suporte.',
  GAME_ACCOUNT_NOT_FOUND: 'A conta vinculada não foi encontrada no jogo. Contate o suporte.',
  MANUAL_PURCHASE_ACCOUNT_INACTIVE: 'Esta conta não está ativa para receber recarga.',
  MANUAL_PURCHASE_REFERENCE_CONFLICT: 'Esta referência já foi usada em outra compra. Verifique antes de continuar.',
  MANUAL_PURCHASE_OPERATION_CONFLICT: 'Esta operação já foi registrada com outros dados. Confira a auditoria e use "Nova recarga" para iniciar outra operação.',
  MANUAL_PURCHASE_INVALID_REFERENCE: 'Referência externa inválida: use de 1 a 200 caracteres em uma única linha.',
  MANUAL_PURCHASE_INVALID_OPERATION: 'Identificador da operação inválido. Recarregue a página e tente novamente.',
  MANUAL_PURCHASE_INCOMPLETE: 'A compra registrada exige verificação administrativa. Não repita a operação.',
  MANUAL_PURCHASE_CONFIRMATION_MISMATCH: 'Digite o login do jogo exatamente como exibido.',
  PASSWORD_SYNC_FAILED: 'Não foi possível sincronizar a senha entre o site e o jogo.',
  PASSWORD_UPDATE_CONFLICT: 'Outra alteração de senha está em andamento. Tente novamente.',
  PASSWORD_FORMAT_INVALID: 'A senha não atende aos requisitos de segurança.',
  PASSWORD_CONFIRMATION_MISMATCH: 'A confirmação deve ser igual à nova senha.',
  FORBIDDEN: 'Acesso negado.',
  INTERNAL_SERVER_ERROR: 'Não foi possível concluir a ação. Tente novamente.',
  INVALID_CREDENTIALS: 'E-mail ou senha inválidos.',
  INVALID_OR_EXPIRED_TOKEN: 'Token inválido ou expirado.',
  EMAIL_NOT_VERIFIED: 'Confirme seu e-mail antes de acessar sua conta.',
  DISCORD_NOT_LINKED: 'Conecte sua conta Discord para resgatar esta recompensa.',
  BATTLE_PASS_CATALOG_INCOMPLETE: 'O catalogo do Passe de Batalha ainda nao esta completo.',
  BATTLE_PASS_CATALOG_NOT_INITIALIZED: 'O catalogo do Passe de Batalha ainda nao foi inicializado.',
  DAILY_LOGIN_REWARD_NOT_CONFIGURED: 'A recompensa do Login Diario ainda nao esta configurada.',
  BATTLE_PASS_NOT_STARTED: 'Passe ainda nao iniciado.',
  BATTLE_PASS_PREMIUM_ORDER_UNAVAILABLE: 'Compra Premium do Passe ainda nao esta configurada.',
  BATTLE_PASS_PREMIUM_DISABLED: 'Passe Premium indisponivel durante o beta.',
  BATTLE_PASS_PREMIUM_REQUIRED: 'Premium necessario para esta recompensa.',
  BATTLE_PASS_REWARD_LOCKED: 'Recompensa bloqueada.',
  DISCORD_ALREADY_LINKED: 'Esta conta Discord ja esta vinculada a outro usuario.',
  DISCORD_RECONNECT_MISMATCH: 'Desconecte a conta atual antes de vincular outro Discord.',
  DISCORD_OAUTH_INVALID_STATE: 'A conexao com o Discord expirou. Tente novamente.',
  DISCORD_OAUTH_FAILED: 'Nao foi possivel conectar sua conta Discord.',
  DISCORD_OAUTH_NOT_CONFIGURED: 'A integracao com Discord esta indisponivel no momento.',
  REGISTRATION_DISCORD_EXPIRED: 'Esta etapa do cadastro expirou. Reinicie o cadastro.',
  LOGIN_BLOCKED_ACCOUNT_LOCKED: 'Muitas tentativas de login. Tente novamente mais tarde.',
  NOT_FOUND: 'Recurso não encontrado.',
  RATE_LIMITED: 'Muitas tentativas. Tente novamente em instantes.',
  SERVICE_UNAVAILABLE: 'Serviço temporariamente indisponível. Tente novamente em instantes.',
  UNAUTHORIZED: 'Sessão expirada. Faça login novamente.',
  UNSUPPORTED_MEDIA_TYPE: 'Não foi possível enviar os dados. Tente novamente.',
}

export class ApiError extends Error {
  code?: string
  status: number

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function getApiBaseUrl() {
  const baseUrl = (import.meta.env.VITE_API_URL ?? DEFAULT_API_URL).replace(/\/+$/, '')
  // Trava de seguranca: em dev nunca falar com a API de producao (ver .env.development).
  if (import.meta.env.DEV && /^https?:\/\/([^/]*\.)?gfroyal\.com(\/|:|$)/i.test(baseUrl)) {
    throw new Error('API de producao bloqueada em modo de desenvolvimento. Ajuste VITE_API_URL em .env.development.')
  }
  return baseUrl
}

function getSafeMessage(errorPayload: BackendErrorPayload | undefined, status: number) {
  const code = errorPayload?.error?.code

  if (code && friendlyMessagesByCode[code]) {
    return friendlyMessagesByCode[code]
  }

  if (status === 409) {
    return friendlyMessagesByCode.CONFLICT
  }

  if (status === 429) {
    return friendlyMessagesByCode.RATE_LIMITED
  }

  return errorPayload?.error?.message || FALLBACK_ERROR_MESSAGE
}

async function parseJsonResponse(response: Response) {
  const contentType = response.headers.get('content-type')

  if (!contentType?.includes('application/json')) {
    return undefined
  }

  return response.json()
}

export function getApiErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return error.message
  }

  return FALLBACK_ERROR_MESSAGE
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { csrf, timeoutMs, ...requestOptions } = options
  const headers = new Headers(requestOptions.headers)
  const hasBody = requestOptions.body !== undefined

  headers.set('Accept', 'application/json')

  if (hasBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (csrf) {
    const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf', {
      method: 'POST',
    })
    headers.set('X-CSRF-Token', csrfToken)
  }

  const effectiveTimeoutMs = timeoutMs ?? DEFAULT_API_TIMEOUT_MS
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs)

  let response: Response

  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...requestOptions,
      body: hasBody ? JSON.stringify(requestOptions.body) : undefined,
      credentials: 'include',
      headers,
      signal: requestOptions.signal
        ? AbortSignal.any([controller.signal, requestOptions.signal])
        : controller.signal,
    })
  } catch (error) {
    if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw new ApiTimeoutError()
    }

    throw error
  } finally {
    clearTimeout(timeoutId)
  }

  const payload = (await parseJsonResponse(response)) as T | BackendErrorPayload | undefined

  if (!response.ok) {
    const errorPayload = payload as BackendErrorPayload | undefined
    const code = errorPayload?.error?.code

    throw new ApiError(getSafeMessage(errorPayload, response.status), response.status, code)
  }

  return payload as T
}
