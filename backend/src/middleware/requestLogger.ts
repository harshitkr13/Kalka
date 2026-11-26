import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';

const SENSITIVE_QUERY_PARAMS = new Set([
  'code',
  'state',
  'nonce',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'secret',
  'password',
  'passwd',
  'pass',
  'key',
  'api_key',
  'apikey',
  'x-api-key',
  'sig',
  'signature',
  'session',
  'sid',
  'session_id',
  'sessionid',
  'auth',
  'jwt',
  'cookie',
  'credential',
]);

function decodeIterative(value: string): string {
  let current = value;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

function isSensitiveParamName(rawKey: string): boolean {
  const decoded = decodeIterative(rawKey);
  const lower = decoded.trim().toLowerCase();
  const baseKey = lower.replace(/\[[^\]]*\]/g, '');
  if (SENSITIVE_QUERY_PARAMS.has(lower) || SENSITIVE_QUERY_PARAMS.has(baseKey)) {
    return true;
  }

  return (
    lower.includes('token') ||
    lower.includes('secret') ||
    lower.includes('nonce') ||
    lower.includes('state') ||
    lower.includes('code') ||
    lower.includes('password') ||
    lower.includes('passwd') ||
    lower.includes('apikey') ||
    lower.includes('api_key') ||
    lower.includes('session') ||
    lower.includes('signature') ||
    lower.includes('cookie') ||
    lower.includes('credential')
  );
}

export function sanitizeUrl(url: string): string {
  try {
    const hashIndex = url.indexOf('#');
    const urlWithoutFragment = hashIndex === -1 ? url : url.slice(0, hashIndex);
    const hasFragment = hashIndex !== -1;

    const qIndex = urlWithoutFragment.indexOf('?');
    if (qIndex === -1) {
      return hasFragment ? `${urlWithoutFragment}#[REDACTED]` : urlWithoutFragment;
    }

    const path = urlWithoutFragment.slice(0, qIndex);
    const queryString = urlWithoutFragment.slice(qIndex + 1);
    const params = new URLSearchParams(queryString);

    let modified = false;
    for (const key of Array.from(new Set(params.keys()))) {
      if (isSensitiveParamName(key)) {
        const count = params.getAll(key).length;
        params.delete(key);
        for (let i = 0; i < Math.max(1, count); i++) {
          params.append(key, '[REDACTED]');
        }
        modified = true;
      }
    }

    const serialized = modified ? `${path}?${params.toString()}` : urlWithoutFragment;
    return hasFragment ? `${serialized}#[REDACTED]` : serialized;
  } catch {
    return url.split('?')[0].split('#')[0];
  }
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    const { method, originalUrl } = req;
    const { statusCode } = res;
    const safeUrl = sanitizeUrl(originalUrl || req.url);
    logger.info(`${method} ${safeUrl} ${statusCode} - ${duration}ms`);
  });

  next();
}
