import {
  ApiFailureCategory,
  backendAvailabilityCoordinator,
  classifyApiFailure,
  DEFAULT_MAX_API_JSON_BYTES,
  DEFAULT_MAX_HEALTH_RESPONSE_BYTES,
  DEFAULT_MUTATION_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  fetchJsonWithBoundedTimeout,
  validateReadinessPayload,
} from './availability/backendAvailability';

export interface SystemHealth {
  ready?: boolean;
  readiness?: string;
  status: string;
  timestamp: string;
  uptime: number;
  environment: string;
  database: string;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  statusCode?: number;
  errorCode?: string;
  failureCategory?: ApiFailureCategory;
  isAvailabilityError?: boolean;
  isProviderDisabled?: boolean;
  isAuthError?: boolean;
  isOutcomeUnknown?: boolean;
}

function normalizeServerApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Server API base URL must use http or https protocol');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const resolvedPath = cleanPath === '' ? '/api' : cleanPath;
  return `${parsed.origin}${resolvedPath}`;
}

/**
 * Resolves the API base URL:
 * - In production browser environments, uses relative same-origin `/api` to route
 *   all requests through the Vercel reverse proxy, preventing third-party cookie blocking.
 * - In local development browser environments, points directly to http://localhost:5000/api.
 * - In server-side / SSR execution, validates an explicit absolute URL and never falls back to localhost in production.
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const isLocalDev =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (isLocalDev && process.env.NEXT_PUBLIC_API_URL?.includes('localhost')) {
      return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '');
    }

    // In production browser environments, always use relative '/api'
    return '/api';
  }

  const configured =
    process.env.INTERNAL_API_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    '';

  if (configured) {
    return normalizeServerApiBaseUrl(configured);
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Missing server API configuration: INTERNAL_API_URL or NEXT_PUBLIC_API_URL must be configured in production.'
    );
  }

  return 'http://localhost:5000/api';
}

/**
 * Safe fetch wrapper for administrative requests ensuring HttpOnly cookies
 * are transmitted and JSON responses are handled uniformly.
 */
export async function apiClient<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const base = getApiBaseUrl();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = endpoint.startsWith('http') ? endpoint : `${base}${cleanEndpoint}`;
  const method = (options.method || 'GET').toUpperCase();
  const isMutating = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
  const timeoutMs = isMutating ? DEFAULT_MUTATION_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS;

  try {
    const { status, parsed, timedOut, abortedExternally, networkError } =
      await fetchJsonWithBoundedTimeout(
        url,
        {
          ...options,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...options.headers,
          },
          credentials: 'include',
        },
        timeoutMs,
        DEFAULT_MAX_API_JSON_BYTES
      );

    if (abortedExternally) {
      return {
        success: false,
        error: 'Request was cancelled.',
        errorCode: 'REQUEST_ABORTED',
      };
    }

    if (timedOut || networkError || status === undefined || !parsed) {
      const msg = isMutating
        ? 'The request timed out or lost connection before confirmation was received. Please verify whether your action completed before repeating it.'
        : 'Our server is starting or temporarily unavailable. This may take about a minute.';
      if (typeof window !== 'undefined') {
        backendAvailabilityCoordinator.markUnavailable(msg);
      }
      return {
        success: false,
        error: msg,
        errorCode: timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        failureCategory: 'availability',
        isAvailabilityError: true,
        isOutcomeUnknown: isMutating,
      };
    }

    if (parsed.isHtmlOrNonJson || !parsed.isJson || !parsed.body) {
      const msg =
        'Our server is starting or returned a temporary unavailable page. Please wait a moment and try again.';
      if (typeof window !== 'undefined') {
        backendAvailabilityCoordinator.markUnavailable(msg);
      }
      return {
        success: false,
        error: msg,
        statusCode: status,
        errorCode: parsed.isOversized ? 'RESPONSE_TOO_LARGE' : 'NON_JSON_RESPONSE',
        failureCategory: 'availability',
        isAvailabilityError: true,
        isOutcomeUnknown: isMutating && status >= 500,
      };
    }

    const data = parsed.body as Record<string, any>;
    const rawErrorObj =
      data?.error && typeof data.error === 'object' ? (data.error as Record<string, any>) : null;
    const errorCode =
      typeof rawErrorObj?.code === 'string'
        ? rawErrorObj.code
        : typeof data?.errorCode === 'string'
        ? data.errorCode
        : undefined;

    if (status < 200 || status >= 300 || !data.success) {
      let errorMsg =
        typeof data?.error === 'string'
          ? data.error
          : typeof rawErrorObj?.message === 'string'
          ? rawErrorObj.message
          : typeof errorCode === 'string'
          ? errorCode
          : typeof data?.message === 'string'
          ? data.message
          : `Request failed with status ${status}`;

      if (Array.isArray(rawErrorObj?.details) && rawErrorObj.details.length > 0) {
        const detailMsgs = rawErrorObj.details
          .map((d: unknown) =>
            d && typeof d === 'object' && 'message' in d && typeof (d as any).message === 'string'
              ? (d as any).message
              : null
          )
          .filter(Boolean);
        if (detailMsgs.length > 0) {
          errorMsg = `${errorMsg}: ${detailMsgs.join(', ')}`;
        }
      }

      const category = classifyApiFailure({
        status,
        contentType: parsed.contentType,
        errorCode,
      });

      if (typeof window !== 'undefined' && category === 'availability') {
        backendAvailabilityCoordinator.markUnavailable(errorMsg);
      }

      return {
        success: false,
        error: errorMsg,
        statusCode: status,
        errorCode,
        failureCategory: category,
        isAvailabilityError: category === 'availability',
        isProviderDisabled: category === 'provider_disabled',
        isAuthError: category === 'auth',
        isOutcomeUnknown: isMutating && (status === 502 || status === 504),
        data: undefined,
      };
    }

    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markReady();
    }

    return data as unknown as ApiResponse<T>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network communication error';
    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markUnavailable(msg);
    }
    return {
      success: false,
      error: msg,
      errorCode: 'NETWORK_ERROR',
      failureCategory: 'availability',
      isAvailabilityError: true,
      isOutcomeUnknown: isMutating,
    };
  }
}

/**
 * Fetch real system health status from backend /api/health.
 * Returns null gracefully if backend is unreachable or starting up.
 */
export async function fetchSystemHealth(): Promise<SystemHealth | null> {
  try {
    const base = getApiBaseUrl();
    const { status, parsed } = await fetchJsonWithBoundedTimeout(
      `${base}/health`,
      {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        cache: 'no-store',
      },
      DEFAULT_REQUEST_TIMEOUT_MS,
      DEFAULT_MAX_HEALTH_RESPONSE_BYTES
    );

    if (status === undefined || !parsed) {
      if (typeof window !== 'undefined') {
        backendAvailabilityCoordinator.markUnavailable();
      }
      return null;
    }

    const validation = validateReadinessPayload(status, parsed);
    if (!validation.ready) {
      if (typeof window !== 'undefined' && validation.category === 'availability') {
        backendAvailabilityCoordinator.markUnavailable(validation.reason);
      }
      return null;
    }

    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markReady(validation.snapshot);
    }

    return validation.snapshot as SystemHealth;
  } catch {
    if (typeof window !== 'undefined') {
      backendAvailabilityCoordinator.markUnavailable();
    }
    return null;
  }
}
