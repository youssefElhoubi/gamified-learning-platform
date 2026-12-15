import type { AuthResponse, AuthUser } from './auth-types';

const DEFAULT_API_BASE_URL = 'http://localhost:4000/api/v1';

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_BASE_URL
).replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

interface SessionHandlers {
  onRefreshed?: (user: AuthUser) => void;
  onExpired?: () => void;
}

// Access token lives in module memory only — never in localStorage or sessionStorage.
let accessToken: string | null = null;
let refreshInFlight: Promise<AuthResponse | null> | null = null;
let sessionHandlers: SessionHandlers = {};

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function setSessionHandlers(handlers: SessionHandlers): void {
  sessionHandlers = handlers;
}

export function getAuthErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 0:
        return 'Cannot reach the server';
      case 401:
        return 'Invalid email or password';
      case 409:
        return 'An account with this email already exists';
      case 429:
        return 'Too many attempts, wait a few minutes';
      default:
        return error.message || 'Request failed';
    }
  }
  return 'Cannot reach the server';
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(body.message)) {
      return body.message.join(', ');
    }
    if (typeof body.message === 'string' && body.message.length > 0) {
      return body.message;
    }
  } catch {
    // Ignore non-JSON error bodies.
  }
  return res.statusText || `Request failed (${res.status})`;
}

async function executeFetch(
  path: string,
  init: RequestInit = {},
  includeAuth = true,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (
    init.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  if (includeAuth && accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server');
  }
}

export async function refreshSession(options?: {
  notifyExpired?: boolean;
}): Promise<AuthResponse | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const notifyExpired = options?.notifyExpired ?? false;

  refreshInFlight = (async () => {
    try {
      const res = await executeFetch('/auth/refresh', { method: 'POST' }, false);
      if (!res.ok) {
        accessToken = null;
        if (notifyExpired) {
          sessionHandlers.onExpired?.();
        }
        return null;
      }

      const data = (await res.json()) as AuthResponse;
      accessToken = data.accessToken;
      sessionHandlers.onRefreshed?.(data.user);
      return data;
    } catch {
      if (notifyExpired) {
        accessToken = null;
        sessionHandlers.onExpired?.();
      }
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface ApiFetchOptions extends RequestInit {
  skipAuth?: boolean;
  skipRefreshOn401?: boolean;
}

export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { skipAuth = false, skipRefreshOn401 = false, ...init } = options;

  let res = await executeFetch(path, init, !skipAuth);

  if (res.status === 401 && !skipAuth && !skipRefreshOn401) {
    const refreshed = await refreshSession({ notifyExpired: true });
    if (!refreshed) {
      throw new ApiError(401, 'Authentication required');
    }

    res = await executeFetch(path, init, true);
    if (res.status === 401) {
      accessToken = null;
      sessionHandlers.onExpired?.();
      throw new ApiError(401, 'Authentication required');
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}
