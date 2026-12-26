import { appConfig } from '@/config/env';
import { tokenStorage } from '@/services/api/token-storage';
import type { User } from '@/types/models';

/** Formato de erro da API: `{ error: { code, message, details? } }`. */
type ErrorBody = {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
};

export type FieldError = { field: string; message: string };

export type ApiSession = {
  accessToken: string;
  refreshToken: string;
  /** Expiração do access token, em segundos desde 1970. */
  expiresAt: number;
};

export type ApiAuthResult = { user: User; session: ApiSession };

export const NETWORK_ERROR_MESSAGE =
  'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.';
export const SESSION_EXPIRED_MESSAGE =
  'Sua sessão expirou. Entre novamente para continuar.';

/** Erro devolvido pela API (ou de conexão, com status 0), pronto para exibir. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: FieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
/** Envio de imagem pode demorar mais em conexões lentas. */
const UPLOAD_TIMEOUT_MS = 60_000;
/** Renova o access token um pouco antes de vencer. */
const REFRESH_MARGIN_SECONDS = 60;

let accessToken: { token: string; expiresAt: number } | null = null;
let refreshing: Promise<User | null> | null = null;
const expiredListeners = new Set<() => void>();

function baseUrl(): string {
  const url = appConfig.apiUrl.trim().replace(/\/+$/, '');
  if (!url) {
    throw new ApiError(
      0,
      'CONFIG',
      'Endereço da API não configurado. Defina EXPO_PUBLIC_API_URL.',
    );
  }
  return url;
}

function fieldErrors(details: unknown): FieldError[] {
  if (!Array.isArray(details)) return [];
  return details.filter(
    (item): item is FieldError =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as FieldError).message === 'string',
  );
}

async function toApiError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as ErrorBody | null;
  const fields = fieldErrors(body?.error?.details);
  // Em erros de validação, a primeira mensagem de campo é mais útil que "Dados inválidos."
  const message =
    fields[0]?.message ??
    body?.error?.message ??
    // Arquivo grande demais: a hospedagem recusa antes de chegar à API.
    (response.status === 413 ? 'A imagem deve ter no máximo 4 MB.' : null) ??
    'Não foi possível concluir a operação. Tente novamente.';
  return new ApiError(
    response.status,
    body?.error?.code ?? 'HTTP_ERROR',
    message,
    fields,
  );
}

async function send(
  path: string,
  init: { method: string; body?: unknown; token?: string },
): Promise<Response> {
  // FormData vai como está: o fetch monta o Content-Type com o boundary.
  const isForm = init.body instanceof FormData;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    isForm ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  );
  try {
    return await fetch(`${baseUrl()}${path}`, {
      method: init.method,
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined && !isForm
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: isForm
        ? (init.body as FormData)
        : init.body !== undefined
          ? JSON.stringify(init.body)
          : undefined,
      signal: controller.signal,
    });
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    throw new ApiError(0, 'NETWORK', NETWORK_ERROR_MESSAGE);
  } finally {
    clearTimeout(timer);
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Guarda a sessão recebida no login, cadastro ou renovação. */
export async function saveSession(session: ApiSession): Promise<void> {
  accessToken = { token: session.accessToken, expiresAt: session.expiresAt };
  await tokenStorage.setRefreshToken(session.refreshToken);
}

/** Apaga a sessão local (logout ou sessão inválida). */
export async function clearSession(): Promise<void> {
  accessToken = null;
  await tokenStorage.clear();
}

function notifyExpired() {
  for (const listener of expiredListeners) listener();
}

/** Avisa quando a sessão expira e não pode ser renovada (o app volta ao login). */
export function onSessionExpired(listener: () => void): () => void {
  expiredListeners.add(listener);
  return () => expiredListeners.delete(listener);
}

/**
 * Troca o refresh token guardado por uma sessão nova e devolve o usuário.
 * `null` se não houver sessão ou se ela foi recusada. Falha de conexão
 * mantém o token guardado e propaga o erro. Chamadas simultâneas
 * compartilham a mesma renovação.
 */
export function refreshSession(): Promise<User | null> {
  refreshing ??= (async () => {
    try {
      const refreshToken = await tokenStorage.getRefreshToken();
      if (!refreshToken) {
        accessToken = null;
        return null;
      }
      const response = await send('/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
      });
      if (response.status === 400 || response.status === 401) {
        await clearSession();
        return null;
      }
      const result = await parse<ApiAuthResult>(response);
      await saveSession(result.session);
      return result.user;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function validAccessToken(): Promise<string | null> {
  const now = Date.now() / 1000;
  if (accessToken && accessToken.expiresAt - REFRESH_MARGIN_SECONDS > now) {
    return accessToken.token;
  }
  const user = await refreshSession();
  return user && accessToken ? accessToken.token : null;
}

async function expired(): Promise<never> {
  await clearSession();
  notifyExpired();
  throw new ApiError(401, 'UNAUTHORIZED', SESSION_EXPIRED_MESSAGE);
}

/**
 * Requisição à API. O corpo pode ser JSON ou FormData (envio de imagem).
 * Com `auth` (padrão), envia o access token, renova-o se
 * estiver vencendo e tenta de novo uma vez se a API responder 401.
 */
export async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  if (options.auth === false) {
    return parse<T>(await send(path, { method, body: options.body }));
  }

  const token = await validAccessToken();
  if (!token) return expired();

  let response = await send(path, { method, body: options.body, token });
  if (response.status === 401) {
    accessToken = null;
    const retryToken = await validAccessToken();
    if (!retryToken) return expired();
    response = await send(path, {
      method,
      body: options.body,
      token: retryToken,
    });
    if (response.status === 401) return expired();
  }
  return parse<T>(response);
}

/** Só para testes: zera o estado em memória. */
export function resetApiClientForTests() {
  accessToken = null;
  refreshing = null;
  expiredListeners.clear();
}
