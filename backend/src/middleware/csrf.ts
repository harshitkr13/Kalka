import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/appError';
import {
  buildAllowedOriginSet,
  extractRefererOrigin,
  matchAllowedOrigin,
} from '../utils/origins';
import { logger } from '../utils/logger';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Validates trusted browser origins for cookie-authenticated state-changing requests.
 * Compatible with Vercel same-origin /api reverse proxy and direct allowed-origin CORS.
 * Deliberately ignores X-Forwarded-Host and Host headers so attackers cannot spoof trust.
 */
export function csrfOriginProtection(req: Request, _res: Response, next: NextFunction): void {
  if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  const trustedOrigins = buildAllowedOriginSet({
    corsOrigins: env.CORS_ORIGIN,
    previewOrigins: env.CORS_PREVIEW_ORIGINS,
    frontendUrl: env.FRONTEND_URL,
    nodeEnv: env.NODE_ENV,
  });

  const rawOrigin = req.get('origin');
  const rawReferer = req.get('referer');
  const secFetchSite = req.get('sec-fetch-site')?.trim().toLowerCase();

  if (rawOrigin !== undefined) {
    const matched = matchAllowedOrigin(rawOrigin, trustedOrigins);
    if (!matched) {
      logger.warn('[CSRF PROTECTION]: Blocked state-changing request with untrusted Origin');
      return next(AppError.forbidden('Untrusted request origin.', 'CSRF_ORIGIN_INVALID'));
    }
    return next();
  }

  if (rawReferer !== undefined) {
    const matchedReferer = extractRefererOrigin(rawReferer, trustedOrigins);
    if (!matchedReferer) {
      logger.warn('[CSRF PROTECTION]: Blocked state-changing request with untrusted Referer');
      return next(AppError.forbidden('Untrusted request referer.', 'CSRF_ORIGIN_INVALID'));
    }
    return next();
  }

  if (secFetchSite === 'cross-site') {
    logger.warn('[CSRF PROTECTION]: Blocked cross-site Sec-Fetch-Site request without trusted Origin');
    return next(AppError.forbidden('Cross-site request blocked.', 'CSRF_ORIGIN_INVALID'));
  }

  // Deliberate defense when both Origin and Referer headers are absent on protected mutations
  logger.warn('[CSRF PROTECTION]: Blocked state-changing request missing Origin and Referer headers');
  return next(
    AppError.forbidden(
      'Trusted Origin or Referer header is required for state-changing requests.',
      'CSRF_ORIGIN_REQUIRED'
    )
  );
}
