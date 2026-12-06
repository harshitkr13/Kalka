/* eslint-disable no-console */
import { env } from '../config/env';

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

const SENSITIVE_LOG_KEY_REGEX =
  /password|passwd|token|secret|key|authorization|bearer|cookie|session|sid|credential/i;

/**
 * Pure, non-mutating log sanitizer handling strings, arrays, nested objects, Error objects, and circular references.
 */
export function sanitizeForLog(
  data: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet<object>()
): unknown {
  if (depth > 4) {
    return '[TRUNCATED]';
  }
  if (typeof data === 'string') {
    return data
      .replace(
        /(password|passwd|token|secret|key|api_key|apikey|client_secret|session_secret|sid|session)=([^&\s]+)/gi,
        '$1=*****'
      )
      .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1*****')
      .replace(/(mongodb(?:\+srv)?:\/\/[^:]+:)([^@]+)(@)/gi, '$1*****$3');
  }
  if (data instanceof Error) {
    return {
      name: data.name,
      message: sanitizeForLog(data.message, depth + 1, seen),
      ...(env.NODE_ENV === 'development' && data.stack
        ? { stack: sanitizeForLog(data.stack, depth + 1, seen) }
        : {}),
    };
  }
  if (data && typeof data === 'object') {
    if (seen.has(data)) {
      return '[CIRCULAR]';
    }
    seen.add(data);

    if (Array.isArray(data)) {
      return data.map((item) => sanitizeForLog(item, depth + 1, seen));
    }

    const copy: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      if (SENSITIVE_LOG_KEY_REGEX.test(key)) {
        copy[key] = '*****';
      } else {
        copy[key] = sanitizeForLog(val, depth + 1, seen);
      }
    }
    return copy;
  }
  return data;
}

function formatMessage(level: LogLevel, message: string, meta?: unknown): string {
  const timestamp = new Date().toISOString();
  const metaStr = meta !== undefined ? ` ${JSON.stringify(sanitizeForLog(meta))}` : '';
  return `[${timestamp}] [${level.toUpperCase()}]: ${message}${metaStr}`;
}

export const logger = {
  info(message: string, meta?: unknown): void {
    console.log(formatMessage('info', message, meta));
  },
  warn(message: string, meta?: unknown): void {
    console.warn(formatMessage('warn', message, meta));
  },
  error(message: string, error?: unknown): void {
    console.error(formatMessage('error', message, error));
  },
  debug(message: string, meta?: unknown): void {
    if (env.NODE_ENV !== 'production') {
      console.log(formatMessage('debug', message, meta));
    }
  },
};
