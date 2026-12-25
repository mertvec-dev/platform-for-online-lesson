import type { ApiResponse, TokenPair } from '../types/api';

// В dev по умолчанию ходим через Vite-прокси (/api -> http://localhost:8000),
// чтобы httponly-куки жили на одном origin с фронтендом (localhost:5173).
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api';
const ACCESS_TOKEN_KEY = 'auditoria-access-token';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getStoredAccessToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(ACCESS_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
    }
  } catch {
    // Игнорируем ошибку недоступного storage
  }
}

let refreshPromise: Promise<string | null> | null = null;
let onAuthExpired: (() => void) | null = null;

export function registerAuthExpiredHandler(handler: () => void): void {
  onAuthExpired = handler;
}

// Один общий refresh на все параллельные 401-запросы: refresh-токен одноразовый
// (jti удаляется атомарно через GETDEL), поэтому двойной запрос уронил бы сессию.
async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        if (!res.ok) return null;
        const body = (await res.json()) as ApiResponse<TokenPair>;
        const newToken = body?.data?.access_token;
        if (!newToken) return null;
        setStoredAccessToken(newToken);
        return newToken;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  skipAuth?: boolean;
  skipRefresh?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, skipAuth = false, skipRefresh = false } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (!skipAuth) {
    const token = getStoredAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && !skipAuth && !skipRefresh) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipRefresh: true });
    }
    setStoredAccessToken(null);
    onAuthExpired?.();
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await res.json()) as ApiResponse<T>;
  } catch {
    payload = null;
  }

  if (!res.ok || (payload && payload.is_success === false)) {
    const message = payload?.message || `Ошибка запроса (${res.status})`;
    throw new ApiError(message, res.status);
  }

  return (payload ? payload.data : (undefined as T));
}

export function buildChatWsUrl(courseId: number): string {
  const explicitWs = import.meta.env.VITE_WS_BASE as string | undefined;
  if (explicitWs) {
    return `${explicitWs.replace(/\/+$/, '')}/ws/chat/${courseId}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/chat/${courseId}`;
}
