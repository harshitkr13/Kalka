const LOCAL_SITE_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export const DEFAULT_SITE_URL = 'https://kalka-co.netlify.app';

export class SiteConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SiteConfigurationError';
  }
}

export function isLocalSiteHostname(hostname: string): boolean {
  return LOCAL_SITE_HOSTNAMES.has(hostname.trim().toLowerCase());
}

/**
 * Validates and normalizes the canonical public site origin from NEXT_PUBLIC_SITE_URL.
 * Rejects relative paths, wildcards, credentials, query strings, fragments, paths,
 * and non-HTTPS origins (except loopback hosts for local development/builds).
 */
export function normalizeSiteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*' || trimmed.includes('*') || trimmed.toLowerCase() === 'null') {
    throw new SiteConfigurationError(
      `Invalid NEXT_PUBLIC_SITE_URL '${rawUrl}': wildcards and empty/null origins are not permitted.`
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SiteConfigurationError(`Invalid NEXT_PUBLIC_SITE_URL '${rawUrl}'.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SiteConfigurationError(
      `Unsupported protocol '${parsed.protocol}' in NEXT_PUBLIC_SITE_URL.`
    );
  }

  if (parsed.protocol === 'http:' && !isLocalSiteHostname(parsed.hostname)) {
    throw new SiteConfigurationError(
      `Non-HTTPS origin '${parsed.origin}' is not permitted in NEXT_PUBLIC_SITE_URL.`
    );
  }

  if (parsed.username || parsed.password) {
    throw new SiteConfigurationError('NEXT_PUBLIC_SITE_URL must not contain embedded credentials.');
  }

  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new SiteConfigurationError(
      'NEXT_PUBLIC_SITE_URL must be an origin without a path, query string, or fragment.'
    );
  }

  return parsed.origin;
}

/**
 * Returns the validated canonical site origin for metadata, JSON-LD, sitemap, and robots.
 * Uses DEFAULT_SITE_URL (https://kalka-co.netlify.app) until custom domain cutover.
 */
export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim() || '';
  if (!configured) {
    return DEFAULT_SITE_URL;
  }
  return normalizeSiteUrl(configured);
}

export function getSiteUrlObject(): URL {
  return new URL(getSiteUrl());
}

export function resolveSiteUrl(pathname = '/'): string {
  const base = getSiteUrl();
  const cleanPath = pathname.trim();
  if (!cleanPath || cleanPath === '/') {
    return base;
  }
  if (/^https?:\/\//i.test(cleanPath)) {
    return cleanPath;
  }
  return `${base}${cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`}`;
}

/**
 * Fails closed against unintended staging indexing: search engine indexing remains
 * disabled unless NEXT_PUBLIC_ALLOW_INDEXING is explicitly set to "true" on a non-local site URL.
 */
export function isSearchIndexingEnabled(): boolean {
  const flag = process.env.NEXT_PUBLIC_ALLOW_INDEXING?.trim().toLowerCase();
  if (flag !== 'true') {
    return false;
  }
  return !isLocalSiteHostname(getSiteUrlObject().hostname);
}
