import { AppError } from './appError';

export const DEFAULT_PRODUCTION_FRONTEND_ORIGIN = 'https://kalka-ten.vercel.app';

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Checks whether an origin points to a local development loopback host.
 */
export function isLocalhostOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Validates and normalizes a single origin entry from configuration or request headers.
 * Rejects wildcards, non-HTTP(S) schemes, credentials, paths, queries, and fragments.
 */
export function normalizeStrictOrigin(rawOrigin: string): string {
  const trimmed = rawOrigin.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*' || trimmed.includes('*') || trimmed.toLowerCase() === 'null') {
    throw new Error(`Invalid origin '${rawOrigin}': wildcards and 'null' origins are not permitted`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid origin URL '${rawOrigin}'`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported origin protocol '${parsed.protocol}' in '${rawOrigin}'`);
  }

  if (parsed.username || parsed.password) {
    throw new Error(`Origin '${rawOrigin}' must not contain embedded credentials`);
  }

  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(`Origin '${rawOrigin}' must not include a path, query string, or fragment`);
  }

  return parsed.origin;
}

/**
 * Validates and splits a comma-separated list of configured origins.
 */
export function parseConfiguredOrigins(rawList: string): string[] {
  const entries = rawList
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  return entries.map((entry) => normalizeStrictOrigin(entry));
}

/**
 * Builds an explicit, environment-driven origin allowlist.
 * - Never trusts localhost/loopback origins in production.
 * - Does not hardcode legacy origins when explicit production origins are configured.
 */
export function buildAllowedOriginSet(config: {
  corsOrigins: string[];
  previewOrigins?: string[];
  frontendUrl?: string;
  nodeEnv?: string;
}): Set<string> {
  const isProd = config.nodeEnv === 'production';
  const set = new Set<string>();

  const addIfPermitted = (raw: string) => {
    const normalized = normalizeStrictOrigin(raw);
    if (isProd && isLocalhostOrigin(normalized)) {
      return;
    }
    set.add(normalized);
  };

  for (const origin of config.corsOrigins) {
    addIfPermitted(origin);
  }

  for (const previewOrigin of config.previewOrigins || []) {
    addIfPermitted(previewOrigin);
  }

  if (config.frontendUrl) {
    addIfPermitted(config.frontendUrl);
  }

  // Fallback only if no valid non-localhost origin was configured in production
  if (isProd && set.size === 0) {
    set.add(DEFAULT_PRODUCTION_FRONTEND_ORIGIN);
  }

  return set;
}

/**
 * Checks whether an incoming request Origin header matches the explicit allowlist.
 * Returns normalized origin if allowed, or null if invalid/untrusted.
 */
export function matchAllowedOrigin(rawOrigin: string, allowedOrigins: Set<string>): string | null {
  try {
    const normalized = normalizeStrictOrigin(rawOrigin);
    return allowedOrigins.has(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

/**
 * Extracts and validates the origin from a Referer header when Origin is omitted.
 */
export function extractRefererOrigin(refererHeader: string, allowedOrigins: Set<string>): string | null {
  try {
    const parsed = new URL(refererHeader.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return allowedOrigins.has(parsed.origin) ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function createCorsOriginError(): AppError {
  return AppError.forbidden('CORS origin not permitted', 'CORS_ORIGIN_FORBIDDEN');
}
