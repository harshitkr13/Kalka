export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  role: string;
  permissions: string[];
  lastLoginAt?: string;
}

export type AuthSessionLookupResult =
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'unauthenticated'; reason?: string }
  | { status: 'unavailable'; reason: string };

import { getApiBaseUrl, resolveApiUrl } from './api';
import {
  backendAvailabilityCoordinator,
  classifyApiFailure,
  DEFAULT_MAX_API_JSON_BYTES,
  DEFAULT_REQUEST_TIMEOUT_MS,
  fetchJsonWithBoundedTimeout,
  fetchWithBoundedTimeout,
} from './availability/backendAvailability';

export function getGoogleLoginUrl(): string {
  const base = getApiBaseUrl();
  return resolveApiUrl(base, '/auth/google');
}

export async function fetchCurrentUserSession(): Promise<AuthSessionLookupResult> {
  const base = getApiBaseUrl();
  const { status, parsed, timedOut, abortedExternally, networkError } =
    await fetchJsonWithBoundedTimeout(
      resolveApiUrl(base, '/auth/me'),
      {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'include',
        cache: 'no-store',
      },
      DEFAULT_REQUEST_TIMEOUT_MS,
      DEFAULT_MAX_API_JSON_BYTES
    );

  if (abortedExternally || timedOut || networkError || status === undefined || !parsed) {
    const reason = timedOut
      ? 'Session verification timed out while backend services start up.'
      : 'Our server is starting or temporarily unavailable. Your session will verify automatically once ready.';
    if (typeof window !== 'undefined' && !abortedExternally) {
      backendAvailabilityCoordinator.markUnavailable(reason);
    }
    return { status: 'unavailable', reason };
  }

  const errorObj =
    parsed.body?.error && typeof parsed.body.error === 'object'
      ? (parsed.body.error as Record<string, unknown>)
      : null;
  const errorCode = typeof errorObj?.code === 'string' ? errorObj.code : null;
  const errorMsg = typeof errorObj?.message === 'string' ? errorObj.message : undefined;

  if (status === 401 || status === 403) {
    return { status: 'unauthenticated', reason: errorMsg };
  }

  const category = classifyApiFailure({
    status,
    contentType: parsed.contentType,
    errorCode,
    isMalformedJson: !parsed.isJson,
  });

  if (parsed.isHtmlOrNonJson || !parsed.isJson || category === 'availability') {
    const reason =
      errorMsg || 'Our server is starting or temporarily unavailable. This may take about a minute.';
    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markUnavailable(reason);
    }
    return { status: 'unavailable', reason };
  }

  if (status >= 200 && status < 300 && parsed.body?.success && parsed.body?.data) {
    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markReady();
    }
    return {
      status: 'authenticated',
      user: parsed.body.data as unknown as AuthUser,
    };
  }

  return { status: 'unauthenticated', reason: errorMsg };
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const result = await fetchCurrentUserSession();
  return result.status === 'authenticated' ? result.user : null;
}

export async function logoutUser(): Promise<boolean> {
  try {
    const base = getApiBaseUrl();
    const { response } = await fetchWithBoundedTimeout(
      resolveApiUrl(base, '/auth/logout'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      },
      DEFAULT_REQUEST_TIMEOUT_MS
    );

    return Boolean(response?.ok);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Logout request failed:', error);
    return false;
  }
}
