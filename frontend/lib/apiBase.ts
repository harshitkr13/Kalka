const LOCAL_DEV_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export class ServerApiConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerApiConfigurationError';
  }
}

export function isLocalHostname(hostname: string): boolean {
  return LOCAL_DEV_HOSTNAMES.has(hostname.trim().toLowerCase());
}

/**
 * Validates and normalizes an explicit absolute server-side backend API base URL.
 * Rejects relative paths (preventing recursive SSR calls to the frontend origin),
 * non-HTTP(S) schemes, embedded credentials, query strings, fragments, and duplicate `/api/api`.
 */
export function normalizeServerApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ServerApiConfigurationError(
      'Missing server API configuration: INTERNAL_API_URL or NEXT_PUBLIC_API_URL must be configured in production.'
    );
  }

  if (trimmed.startsWith('/')) {
    throw new ServerApiConfigurationError(
      `Invalid server API configuration: relative URL '${trimmed}' cannot be used for server-side requests. Set INTERNAL_API_URL to an explicit absolute backend URL.`
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ServerApiConfigurationError(`Invalid server API base URL '${rawUrl}'`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ServerApiConfigurationError('Server API base URL must use http or https protocol');
  }
  if (parsed.username || parsed.password) {
    throw new ServerApiConfigurationError('Server API base URL must not contain embedded credentials');
  }
  if (parsed.search || parsed.hash) {
    throw new ServerApiConfigurationError('Server API base URL must not include a query string or fragment');
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '').replace(/(\/api)+$/i, '/api');
  const resolvedPath = cleanPath === '' ? '/api' : cleanPath;
  return `${parsed.origin}${resolvedPath}`;
}

function normalizeLocalDevBrowserUrl(rawUrl?: string): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  if (trimmed === '/api' || trimmed === '/api/') {
    return '/api';
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return null;
    }
    if (!isLocalHostname(parsed.hostname)) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '').replace(/(\/api)+$/i, '/api');
    const resolvedPath = cleanPath === '' ? '/api' : cleanPath;
    return `${parsed.origin}${resolvedPath}`;
  } catch {
    return null;
  }
}

/**
 * Resolves the API base URL across browser, local dev, and hosted SSR contexts:
 * - Hosted non-local browsers: always same-origin `/api` (routed through Netlify external proxy).
 * - Localhost / loopback browsers: uses normalized loopback `NEXT_PUBLIC_API_URL` or `/api`.
 * - Server / SSR / build: prefers explicit absolute `INTERNAL_API_URL` (rejects relative paths),
 *   never falls back to localhost when `NODE_ENV === 'production'`.
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const hostname = window.location?.hostname || '';
    if (isLocalHostname(hostname)) {
      const localBrowserUrl = normalizeLocalDevBrowserUrl(process.env.NEXT_PUBLIC_API_URL);
      if (localBrowserUrl) {
        return localBrowserUrl;
      }
    }
    return '/api';
  }

  const internalConfigured = process.env.INTERNAL_API_URL?.trim() || '';
  if (internalConfigured) {
    return normalizeServerApiBaseUrl(internalConfigured);
  }

  const publicConfigured = process.env.NEXT_PUBLIC_API_URL?.trim() || '';
  if (publicConfigured) {
    if (publicConfigured.startsWith('/')) {
      throw new ServerApiConfigurationError(
        `Invalid server API configuration: INTERNAL_API_URL must be set to an explicit absolute backend URL when NEXT_PUBLIC_API_URL is relative ('${publicConfigured}').`
      );
    }
    const normalized = normalizeServerApiBaseUrl(publicConfigured);
    const parsed = new URL(normalized);
    if (process.env.NODE_ENV === 'production' && isLocalHostname(parsed.hostname)) {
      throw new ServerApiConfigurationError(
        'Invalid server API configuration: INTERNAL_API_URL must be set explicitly in production; cannot fall back to loopback NEXT_PUBLIC_API_URL.'
      );
    }
    return normalized;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new ServerApiConfigurationError(
      'Missing server API configuration: INTERNAL_API_URL or NEXT_PUBLIC_API_URL must be configured in production.'
    );
  }

  return 'http://localhost:5000/api';
}

function assertSafeRelativeEndpointPath(pathPart: string, originalEndpoint: string): void {
  // eslint-disable-next-line no-control-regex
  if (/\\|[\x00-\x1f\x7f]/.test(pathPart)) {
    throw new Error(`Invalid characters in API endpoint '${originalEndpoint}'`);
  }

  for (const segment of pathPart.split('/')) {
    if (!segment) continue;
    let current = segment;
    for (let pass = 0; pass < 3; pass += 1) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(current);
      } catch {
        if (pass === 0) {
          throw new Error(`Malformed percent-encoding in API endpoint '${originalEndpoint}'`);
        }
        break;
      }
      if (
        decoded === '.' ||
        decoded === '..' ||
        decoded.includes('/') ||
        decoded.includes('\\') ||
        // eslint-disable-next-line no-control-regex
        /[\x00-\x1f\x7f]/.test(decoded)
      ) {
        throw new Error(`Dot-segment path traversal is not allowed in API endpoint '${originalEndpoint}'`);
      }
      if (decoded === current) {
        break;
      }
      current = decoded;
    }
    if (segment === '.' || segment === '..') {
      throw new Error(`Dot-segment path traversal is not allowed in API endpoint '${originalEndpoint}'`);
    }
  }
}

/**
 * Joins a resolved API base URL with a relative API endpoint path cleanly,
 * preventing trailing-slash drift, absolute/protocol-relative overrides,
 * dot-segment traversal, and duplicate `/api/api` prefixes.
 */
export function resolveApiUrl(base: string, endpoint: string): string {
  const cleanBase = base.trim().replace(/\/+$/, '') || '/api';
  const rawEndpoint = endpoint.trim();

  if (!rawEndpoint) {
    return cleanBase;
  }

  if (rawEndpoint.startsWith('//') || /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(rawEndpoint)) {
    throw new Error(`Relative API endpoint expected; received '${endpoint}'`);
  }

  const suffixIdx = rawEndpoint.search(/[?#]/);
  const rawPath = suffixIdx === -1 ? rawEndpoint : rawEndpoint.slice(0, suffixIdx);
  const suffix = suffixIdx === -1 ? '' : rawEndpoint.slice(suffixIdx);

  let normalizedPath = rawPath === '' ? '/' : rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  assertSafeRelativeEndpointPath(normalizedPath, endpoint);

  if (
    cleanBase.toLowerCase().endsWith('/api') &&
    (normalizedPath.toLowerCase() === '/api' || normalizedPath.toLowerCase().startsWith('/api/'))
  ) {
    normalizedPath = normalizedPath.slice(4) || '/';
  }

  const joinedPath = normalizedPath === '/' ? cleanBase : `${cleanBase}${normalizedPath}`;
  return `${joinedPath}${suffix}`;
}
