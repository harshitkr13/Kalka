import { getApiBaseUrl, resolveApiUrl } from '../apiBase';

export type BackendAvailabilityStatus =
  | 'unknown'
  | 'checking'
  | 'ready'
  | 'unavailable'
  | 'timed_out';

export type ApiFailureCategory =
  | 'availability'
  | 'provider_disabled'
  | 'auth'
  | 'rate_limit'
  | 'validation'
  | 'not_found'
  | 'client_or_server_business';

export interface BackendReadinessSnapshot {
  ready?: boolean;
  readiness?: 'ready' | 'unavailable' | string;
  status: string;
  timestamp: string;
  uptime: number;
  environment: string;
  database: string;
}

export interface BackendAvailabilityState {
  status: BackendAvailabilityStatus;
  attemptCount: number;
  elapsedMs: number;
  startedAt: number | null;
  lastCheckedAt: number | null;
  lastReadyAt: number | null;
  lastError: string | null;
  isOffline: boolean;
}

export interface ReadinessCheckResult {
  ready: boolean;
  status: BackendAvailabilityStatus;
  snapshot?: BackendReadinessSnapshot;
  error?: string;
}

export interface BackendAvailabilityOptions {
  probeTimeoutMs?: number;
  totalWindowMs?: number;
  backoffScheduleMs?: readonly number[];
  maxBackoffMs?: number;
  fetchFn?: typeof fetch;
  getBaseUrl?: () => string;
}

export const DEFAULT_PROBE_TIMEOUT_MS = 9000;
export const DEFAULT_TOTAL_WINDOW_MS = 90000;
export const DEFAULT_BACKOFF_SCHEDULE_MS = [1500, 2500, 3500, 5000] as const;
export const DEFAULT_MAX_BACKOFF_MS = 5000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 12000;
export const DEFAULT_MUTATION_TIMEOUT_MS = 15000;
export const DEFAULT_MAX_HEALTH_RESPONSE_BYTES = 64 * 1024;
export const DEFAULT_MAX_API_JSON_BYTES = 2 * 1024 * 1024;

export const PROVIDER_DISABLED_ERROR_CODES = new Set<string>([
  'MEDIA_STORAGE_DISABLED',
  'MEDIA_STORAGE_MISCONFIGURED',
  'MEDIA_PERMANENT_DELETE_DISABLED',
  'RESUME_STORAGE_UNAVAILABLE',
  'EMAIL_DISABLED',
]);

export const TRANSIENT_BUSY_ERROR_CODES = new Set<string>([
  'SERVICE_BUSY',
  'APPLICATION_REF_COLLISION',
  'APPLICATION_PERSISTENCE_FAILED',
  'RESUME_STORAGE_DELETE_FAILED',
]);

export const AUTH_ERROR_CODES = new Set<string>([
  'UNAUTHORIZED',
  'UNAUTHENTICATED',
  'UNAUTHORIZED_ADMIN',
  'ACCOUNT_DISABLED',
  'FORBIDDEN',
  'CSRF_ORIGIN_INVALID',
  'CSRF_ORIGIN_REQUIRED',
  'CORS_ORIGIN_FORBIDDEN',
]);

function resolveDefaultBaseUrl(): string {
  return getApiBaseUrl();
}

function isJsonContentType(contentType: string): boolean {
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() || '';
  if (!mediaType) return true;
  return mediaType === 'application/json' || mediaType.endsWith('+json');
}

export function classifyApiFailure(input: {
  status?: number;
  contentType?: string | null;
  errorCode?: string | null;
  isNetworkError?: boolean;
  isTimeout?: boolean;
  isMalformedJson?: boolean;
}): ApiFailureCategory {
  const code = (input.errorCode || '').trim().toUpperCase();
  if (code && PROVIDER_DISABLED_ERROR_CODES.has(code)) {
    return 'provider_disabled';
  }

  if (input.status === 401 || input.status === 403 || (code && AUTH_ERROR_CODES.has(code))) {
    return 'auth';
  }

  if (input.status === 429 || code === 'RATE_LIMIT_EXCEEDED' || code === 'SERVICE_BUSY') {
    return 'rate_limit';
  }

  if (input.status === 404) {
    return 'not_found';
  }

  if (input.status === 400 || input.status === 409 || input.status === 413 || input.status === 422) {
    return 'validation';
  }

  if (code && TRANSIENT_BUSY_ERROR_CODES.has(code)) {
    return 'client_or_server_business';
  }

  const ct = input.contentType || '';
  const isNonJsonContentType = Boolean(ct.trim()) && !isJsonContentType(ct);

  if (
    input.isNetworkError ||
    input.isTimeout ||
    input.isMalformedJson ||
    isNonJsonContentType ||
    input.status === 502 ||
    input.status === 503 ||
    input.status === 504
  ) {
    return 'availability';
  }

  return 'client_or_server_business';
}

export interface ParsedResponsePayload {
  isJson: boolean;
  isHtmlOrNonJson: boolean;
  isOversized?: boolean;
  body: Record<string, unknown> | null;
  contentType: string;
}

async function cancelBodySafely(res: Response): Promise<void> {
  try {
    if (res.body && !res.body.locked) {
      await Promise.race([
        res.body.cancel().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 40)),
      ]);
    }
  } catch {
    // Ignore cancellation failures
  }
}

async function readBoundedText(
  res: Response,
  maxBytes: number
): Promise<{ text: string | null; oversized: boolean }> {
  const rawContentLength = res.headers?.get?.('content-length');
  if (rawContentLength !== null && rawContentLength !== undefined) {
    const trimmedLen = rawContentLength.trim();
    if (/^\d+$/.test(trimmedLen)) {
      const declaredBytes = Number(trimmedLen);
      if (Number.isSafeInteger(declaredBytes) && declaredBytes > maxBytes) {
        await cancelBodySafely(res);
        return { text: null, oversized: true };
      }
    }
  }

  if (res.body && typeof res.body.getReader === 'function' && !res.body.locked) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: false });
    const chunks: string[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            try {
              await reader.cancel();
            } catch {
              // Ignore
            }
            return { text: null, oversized: true };
          }
          chunks.push(decoder.decode(value, { stream: true }));
        }
      }
      chunks.push(decoder.decode());
      return { text: chunks.join(''), oversized: false };
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore already-released lock
      }
    }
  }

  const rawText = await res.text();
  if (rawText.length > maxBytes) {
    return { text: null, oversized: true };
  }
  return { text: rawText, oversized: false };
}

export async function parseJsonResponseSafely(
  res: Response,
  maxBytes = DEFAULT_MAX_API_JSON_BYTES
): Promise<ParsedResponsePayload> {
  const contentType = res.headers?.get?.('content-type') || '';
  if (contentType.trim() && !isJsonContentType(contentType)) {
    await cancelBodySafely(res);
    return {
      isJson: false,
      isHtmlOrNonJson: true,
      body: null,
      contentType,
    };
  }

  try {
    const { text, oversized } = await readBoundedText(res, maxBytes);
    if (oversized) {
      return {
        isJson: false,
        isHtmlOrNonJson: false,
        isOversized: true,
        body: null,
        contentType,
      };
    }

    if (!text || !text.trim()) {
      return {
        isJson: false,
        isHtmlOrNonJson: false,
        body: null,
        contentType,
      };
    }

    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        isJson: false,
        isHtmlOrNonJson: false,
        body: null,
        contentType,
      };
    }
    return {
      isJson: true,
      isHtmlOrNonJson: false,
      body: parsed as Record<string, unknown>,
      contentType,
    };
  } catch {
    return {
      isJson: false,
      isHtmlOrNonJson: false,
      body: null,
      contentType,
    };
  }
}

export function validateReadinessPayload(
  status: number,
  parsed: ParsedResponsePayload
): { ready: true; snapshot: BackendReadinessSnapshot } | { ready: false; reason: string; category: ApiFailureCategory } {
  if (parsed.isHtmlOrNonJson) {
    return {
      ready: false,
      reason: 'Server is still starting up and returned a temporary startup page.',
      category: 'availability',
    };
  }

  if (!parsed.isJson || !parsed.body) {
    return {
      ready: false,
      reason: 'Backend returned an invalid readiness payload.',
      category: 'availability',
    };
  }

  const body = parsed.body;
  const errorObj =
    body.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : null;
  const errorCode = typeof errorObj?.code === 'string' ? errorObj.code : null;
  const errorMessage = typeof errorObj?.message === 'string' ? errorObj.message : null;

  if (status !== 200 || body.success !== true) {
    return {
      ready: false,
      reason: errorMessage || `Backend health check returned HTTP ${status}.`,
      category: classifyApiFailure({
        status,
        contentType: parsed.contentType,
        errorCode,
      }),
    };
  }

  const data =
    body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null;
  if (!data) {
    return {
      ready: false,
      reason: 'Backend readiness response is missing status payload.',
      category: 'availability',
    };
  }

  const readinessFlag = typeof data.ready === 'boolean' ? data.ready : null;
  const readinessLabel = typeof data.readiness === 'string' ? data.readiness : null;
  const healthStatus = typeof data.status === 'string' ? data.status : '';

  const isHealthyStatus = healthStatus === 'healthy' || healthStatus === 'ready';
  const isReadyFlagOk = readinessFlag === null ? isHealthyStatus : readinessFlag === true;
  const isReadinessLabelOk = readinessLabel !== 'unavailable';

  if (!isHealthyStatus || !isReadyFlagOk || !isReadinessLabelOk) {
    return {
      ready: false,
      reason: errorMessage || 'Backend service reported that it is not yet ready.',
      category: 'availability',
    };
  }

  return {
    ready: true,
    snapshot: data as unknown as BackendReadinessSnapshot,
  };
}

export async function fetchWithBoundedTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): Promise<{ response?: Response; timedOut: boolean; abortedExternally: boolean; networkError?: unknown }> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  if (externalSignal?.aborted) {
    return { timedOut: false, abortedExternally: true };
  }

  let timedOut = false;
  let abortedExternally = false;

  const onExternalAbort = () => {
    abortedExternally = true;
    controller.abort();
  };

  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(50, timeoutMs));

  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    return { response, timedOut: false, abortedExternally: false };
  } catch (err) {
    if (abortedExternally || externalSignal?.aborted) {
      return { timedOut: false, abortedExternally: true, networkError: err };
    }
    if (timedOut) {
      return { timedOut: true, abortedExternally: false, networkError: err };
    }
    return { timedOut: false, abortedExternally: false, networkError: err };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Executes fetch AND parses a bounded JSON response under a SINGLE shared AbortController
 * deadline covering TCP/TLS connect, response headers, body streaming, and JSON parsing.
 */
export async function fetchJsonWithBoundedTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_API_JSON_BYTES,
  fetchFn: typeof fetch = fetch
): Promise<{
  status?: number;
  parsed?: ParsedResponsePayload;
  timedOut: boolean;
  abortedExternally: boolean;
  networkError?: unknown;
}> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  if (externalSignal?.aborted) {
    return { timedOut: false, abortedExternally: true };
  }

  let timedOut = false;
  let abortedExternally = false;

  const onExternalAbort = () => {
    abortedExternally = true;
    controller.abort();
  };

  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(50, timeoutMs));

  try {
    const response = await fetchFn(input, {
      ...init,
      signal: controller.signal,
    });
    const parsed = await parseJsonResponseSafely(response, maxBytes);
    if (timedOut) {
      return { timedOut: true, abortedExternally: false };
    }
    return {
      status: response.status,
      parsed,
      timedOut: false,
      abortedExternally: false,
    };
  } catch (err) {
    if (abortedExternally || externalSignal?.aborted) {
      return { timedOut: false, abortedExternally: true, networkError: err };
    }
    if (timedOut) {
      return { timedOut: true, abortedExternally: false, networkError: err };
    }
    return { timedOut: false, abortedExternally: false, networkError: err };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function waitWithSignal(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export interface BackendAvailabilityCoordinator {
  getState: () => BackendAvailabilityState;
  subscribe: (
    listener: (state: BackendAvailabilityState) => void,
    options?: { passive?: boolean }
  ) => () => void;
  acquireConsumer: () => () => void;
  ensureReady: (options?: { force?: boolean }) => Promise<ReadinessCheckResult>;
  retry: () => Promise<ReadinessCheckResult>;
  cancel: (reason?: string) => void;
  markUnavailable: (reason?: string) => void;
  markReady: (snapshot?: BackendReadinessSnapshot) => void;
  destroy: () => void;
}

export function createBackendAvailabilityCoordinator(
  options: BackendAvailabilityOptions = {}
): BackendAvailabilityCoordinator {
  const probeTimeoutMs = Math.min(
    Math.max(500, options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS),
    15000
  );
  const totalWindowMs = Math.min(
    Math.max(probeTimeoutMs, options.totalWindowMs ?? DEFAULT_TOTAL_WINDOW_MS),
    DEFAULT_TOTAL_WINDOW_MS
  );
  const maxBackoffMs = Math.min(
    Math.max(250, options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS),
    DEFAULT_MAX_BACKOFF_MS
  );
  const backoffScheduleMs = options.backoffScheduleMs ?? DEFAULT_BACKOFF_SCHEDULE_MS;
  const resolveFetch = () => options.fetchFn ?? fetch;
  const resolveBaseUrl = options.getBaseUrl ?? resolveDefaultBaseUrl;

  let state: BackendAvailabilityState = {
    status: 'unknown',
    attemptCount: 0,
    elapsedMs: 0,
    startedAt: null,
    lastCheckedAt: null,
    lastReadyAt: null,
    lastError: null,
    isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
  };

  const listeners = new Map<(next: BackendAvailabilityState) => void, { passive: boolean }>();
  let activeConsumerCount = 0;
  let hadConsumerDuringRun = false;
  let releaseCheckTimer: ReturnType<typeof setTimeout> | null = null;
  let sequenceId = 0;
  let activeController: AbortController | null = null;
  let activeRunPromise: Promise<ReadinessCheckResult> | null = null;
  let elapsedTicker: ReturnType<typeof setInterval> | null = null;

  const stopElapsedTicker = () => {
    if (elapsedTicker !== null) {
      clearInterval(elapsedTicker);
      elapsedTicker = null;
    }
  };

  const emit = (patch: Partial<BackendAvailabilityState>) => {
    state = { ...state, ...patch };
    listeners.forEach((_meta, listener) => {
      listener(state);
    });
  };

  const cancel = (reason = 'Connection check paused. Select Retry to reconnect.') => {
    sequenceId += 1;
    stopElapsedTicker();
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    activeRunPromise = null;

    if (state.status === 'checking') {
      const elapsed = state.startedAt ? Math.max(0, Date.now() - state.startedAt) : state.elapsedMs;
      emit({
        status: 'unavailable',
        elapsedMs: elapsed,
        lastError: reason,
      });
    }
  };

  const markUnavailable = (
    reason = 'Our server is starting or temporarily unavailable. This may take about a minute.'
  ) => {
    if (state.status === 'checking') return;
    emit({
      status: 'unavailable',
      lastCheckedAt: Date.now(),
      lastError: reason,
      isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
    });
  };

  const markReady = (_snapshot?: BackendReadinessSnapshot) => {
    if (state.status === 'checking') {
      sequenceId += 1;
      stopElapsedTicker();
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      activeRunPromise = null;
    }

    const now = Math.max(Date.now(), (state.lastReadyAt ?? 0) + 1);
    hadConsumerDuringRun = false;
    emit({
      status: 'ready',
      lastCheckedAt: now,
      lastReadyAt: now,
      lastError: null,
      isOffline: false,
      elapsedMs: state.startedAt ? Math.max(0, now - state.startedAt) : 0,
    });
  };

  const probeOnce = async (
    timeoutMs: number,
    signal: AbortSignal
  ): Promise<
    | { ok: true; snapshot: BackendReadinessSnapshot }
    | { ok: false; aborted: boolean; reason: string; snapshot?: BackendReadinessSnapshot }
  > => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ok: false,
        aborted: false,
        reason: 'Your device appears to be offline.',
      };
    }

    const fetchImpl = resolveFetch();
    const healthUrl = resolveApiUrl(resolveBaseUrl(), '/health');

    const controller = new AbortController();
    let timedOut = false;
    let externallyAborted = false;

    const onParentAbort = () => {
      externallyAborted = true;
      controller.abort();
    };

    if (signal.aborted) {
      return { ok: false, aborted: true, reason: 'Cancelled' };
    }
    signal.addEventListener('abort', onParentAbort, { once: true });

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(50, timeoutMs));

    try {
      const res = await fetchImpl(healthUrl, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      const parsed = await parseJsonResponseSafely(res, DEFAULT_MAX_HEALTH_RESPONSE_BYTES);
      if (timedOut) {
        return {
          ok: false,
          aborted: false,
          reason: 'Health probe timed out while reading backend readiness response.',
        };
      }
      const validation = validateReadinessPayload(res.status, parsed);
      if (validation.ready) {
        return { ok: true, snapshot: validation.snapshot };
      }

      return {
        ok: false,
        aborted: false,
        reason: validation.reason,
      };
    } catch {
      if (externallyAborted || signal.aborted) {
        return { ok: false, aborted: true, reason: 'Cancelled' };
      }
      return {
        ok: false,
        aborted: false,
        reason: timedOut
          ? 'Health probe timed out while waiting for backend startup.'
          : 'Unable to reach backend services right now.',
      };
    } finally {
      clearTimeout(timeoutTimer);
      signal.removeEventListener('abort', onParentAbort);
    }
  };

  const ensureReady = async (runOptions: { force?: boolean } = {}): Promise<ReadinessCheckResult> => {
    if (!runOptions.force && state.status === 'ready') {
      return { ready: true, status: 'ready' };
    }

    if (activeRunPromise && !runOptions.force) {
      return activeRunPromise;
    }

    if (runOptions.force && state.status === 'checking') {
      cancel();
    }

    const runSequenceId = ++sequenceId;
    const controller = new AbortController();
    activeController = controller;
    hadConsumerDuringRun = activeConsumerCount > 0;
    const startedAt = Date.now();
    const deadline = startedAt + totalWindowMs;

    stopElapsedTicker();
    emit({
      status: 'checking',
      attemptCount: 0,
      elapsedMs: 0,
      startedAt,
      lastError: null,
      isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
    });

    elapsedTicker = setInterval(() => {
      if (runSequenceId !== sequenceId || controller.signal.aborted) {
        stopElapsedTicker();
        return;
      }
      const elapsed = Math.max(0, Date.now() - startedAt);
      emit({ elapsedMs: Math.min(elapsed, totalWindowMs) });
    }, 1000);

    let runPromise!: Promise<ReadinessCheckResult>;
    runPromise = (async (): Promise<ReadinessCheckResult> => {
      try {
        let attemptIndex = 0;

        while (runSequenceId === sequenceId && !controller.signal.aborted) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            emit({
              status: 'unavailable',
              isOffline: true,
              lastCheckedAt: Date.now(),
              elapsedMs: Math.max(0, Date.now() - startedAt),
              lastError: 'Device appears offline. Restore internet connectivity and retry.',
            });
            return {
              ready: false,
              status: 'unavailable',
              error: 'Device appears offline. Restore internet connectivity and retry.',
            };
          }

          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) {
            emit({
              status: 'timed_out',
              elapsedMs: totalWindowMs,
              lastCheckedAt: Date.now(),
              lastError:
                'Services are taking longer than expected to start. Please try again in a moment.',
            });
            return {
              ready: false,
              status: 'timed_out',
              error:
                'Services are taking longer than expected to start. Please try again in a moment.',
            };
          }

          const currentTimeout = Math.min(probeTimeoutMs, remainingMs);
          attemptIndex += 1;
          const result = await probeOnce(currentTimeout, controller.signal);

          if (runSequenceId !== sequenceId || (!result.ok && result.aborted) || controller.signal.aborted) {
            return {
              ready: false,
              status: state.status,
              error: state.lastError ?? 'Cancelled',
            };
          }

          const now = Date.now();
          if (result.ok) {
            const monotonicReadyAt = Math.max(now, (state.lastReadyAt ?? 0) + 1);
            emit({
              status: 'ready',
              attemptCount: attemptIndex,
              elapsedMs: Math.max(0, now - startedAt),
              lastCheckedAt: now,
              lastReadyAt: monotonicReadyAt,
              lastError: null,
              isOffline: false,
            });
            return {
              ready: true,
              status: 'ready',
              snapshot: result.snapshot,
            };
          }

          const afterProbeRemaining = deadline - Date.now();
          const scheduledDelay =
            backoffScheduleMs[Math.min(attemptIndex - 1, backoffScheduleMs.length - 1)] ??
            maxBackoffMs;
          const waitMs = Math.min(scheduledDelay, maxBackoffMs);

          if (afterProbeRemaining <= waitMs || afterProbeRemaining <= 250) {
            emit({
              status: 'timed_out',
              attemptCount: attemptIndex,
              elapsedMs: Math.min(totalWindowMs, Math.max(0, now - startedAt)),
              lastCheckedAt: now,
              lastError:
                'Services did not finish starting within the connection window. Please select Retry or use our direct desk.',
            });
            return {
              ready: false,
              status: 'timed_out',
              error:
                'Services did not finish starting within the connection window. Please select Retry or use our direct desk.',
            };
          }

          emit({
            status: 'checking',
            attemptCount: attemptIndex,
            elapsedMs: Math.max(0, now - startedAt),
            lastCheckedAt: now,
            lastError: result.reason,
          });

          const continued = await waitWithSignal(waitMs, controller.signal);
          if (!continued || runSequenceId !== sequenceId || controller.signal.aborted) {
            return {
              ready: false,
              status: state.status,
              error: state.lastError ?? 'Cancelled',
            };
          }
        }

        return {
          ready: false,
          status: state.status,
          error: state.lastError ?? 'Connection check interrupted.',
        };
      } catch (err) {
        if (runSequenceId === sequenceId) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : 'Unable to reach backend services right now.';
          emit({
            status: 'unavailable',
            lastCheckedAt: Date.now(),
            elapsedMs: Math.max(0, Date.now() - startedAt),
            lastError: message,
          });
          return {
            ready: false,
            status: 'unavailable',
            error: message,
          };
        }
        return {
          ready: false,
          status: state.status,
          error: state.lastError ?? 'Connection check interrupted.',
        };
      } finally {
        if (runSequenceId === sequenceId) {
          stopElapsedTicker();
          if (activeController === controller) {
            activeController = null;
          }
          if (activeRunPromise === runPromise) {
            activeRunPromise = null;
          }
        }
      }
    })();

    activeRunPromise = runPromise;
    return runPromise;
  };

  const retry = async (): Promise<ReadinessCheckResult> => {
    return ensureReady({ force: true });
  };

  const acquireConsumer = () => {
    if (releaseCheckTimer !== null) {
      clearTimeout(releaseCheckTimer);
      releaseCheckTimer = null;
    }
    activeConsumerCount += 1;
    if (state.status === 'checking') {
      hadConsumerDuringRun = true;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      activeConsumerCount = Math.max(0, activeConsumerCount - 1);
      if (activeConsumerCount === 0 && hadConsumerDuringRun && state.status === 'checking') {
        if (releaseCheckTimer !== null) {
          clearTimeout(releaseCheckTimer);
        }
        // Short 50ms grace period tolerates React StrictMode synchronous double-effect cleanup/remount
        // and same-tick route swaps between unavailable pages while promptly stopping abandoned probes.
        releaseCheckTimer = setTimeout(() => {
          releaseCheckTimer = null;
          if (activeConsumerCount === 0 && hadConsumerDuringRun && state.status === 'checking') {
            cancel('Connection check paused after leaving the unavailable view.');
          }
        }, 50);
      }
    };
  };

  const subscribe = (
    listener: (next: BackendAvailabilityState) => void,
    subscribeOptions: { passive?: boolean } = {}
  ) => {
    const isPassive = Boolean(subscribeOptions.passive);
    listeners.set(listener, { passive: isPassive });
    return () => {
      listeners.delete(listener);
      if (!isPassive) {
        let remainingActiveListeners = 0;
        listeners.forEach((meta) => {
          if (!meta.passive) remainingActiveListeners += 1;
        });
        if (remainingActiveListeners === 0 && activeConsumerCount === 0 && state.status === 'checking') {
          cancel();
        }
      }
    };
  };

  const destroy = () => {
    if (releaseCheckTimer !== null) {
      clearTimeout(releaseCheckTimer);
      releaseCheckTimer = null;
    }
    activeConsumerCount = 0;
    hadConsumerDuringRun = false;
    cancel();
    listeners.clear();
    state = {
      status: 'unknown',
      attemptCount: 0,
      elapsedMs: 0,
      startedAt: null,
      lastCheckedAt: null,
      lastReadyAt: null,
      lastError: null,
      isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
    };
  };

  return {
    getState: () => state,
    subscribe,
    acquireConsumer,
    ensureReady,
    retry,
    cancel,
    markUnavailable,
    markReady,
    destroy,
  };
}

export const backendAvailabilityCoordinator = createBackendAvailabilityCoordinator();
