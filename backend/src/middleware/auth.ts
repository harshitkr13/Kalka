import { Request, Response, NextFunction } from 'express';
import { User, IUser, UserRole } from '../models/User';
import { Permission, hasAllPermissions } from '../modules/auth/permissions';
import { AppError } from '../utils/appError';
import { logger } from '../utils/logger';
import { env } from '../config/env';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    oauthState?: string;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: IUser;
    }
  }
}

const SESSION_CLEANUP_TIMEOUT_MS = 1000;

async function clearSessionAndCookie(req: Request, res: Response): Promise<void> {
  const isProduction = env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
  if (req.session && typeof req.session.destroy === 'function') {
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutHandle);
          resolve();
        }
      };

      const timeoutHandle = setTimeout(() => {
        logger.warn('[AUTH MIDDLEWARE]: Session destroy timed out; proceeding with fail-closed rejection');
        finish();
      }, SESSION_CLEANUP_TIMEOUT_MS);
      if (typeof timeoutHandle.unref === 'function') {
        timeoutHandle.unref();
      }

      try {
        req.session.destroy((err) => {
          if (err && !settled) {
            logger.warn('[AUTH MIDDLEWARE]: Failed to destroy revoked session cleanly');
          }
          finish();
        });
      } catch {
        logger.warn('[AUTH MIDDLEWARE]: Session destroy threw unexpectedly during revocation');
        finish();
      }
    });
  }
  res.clearCookie('kalka.sid', {
    path: '/',
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
  });
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.session?.userId;
    if (!userId) {
      const cookieHeader = req.headers.cookie;
      const hasCookieHeader = Boolean(cookieHeader);
      const hasKalkaCookie = Boolean(cookieHeader?.includes('kalka.sid'));
      logger.warn(
        `[AUTH MIDDLEWARE]: No authenticated session found. hasCookieHeader=${hasCookieHeader}, hasKalkaCookie=${hasKalkaCookie}, secure=${req.secure}, protocol=${req.protocol}`
      );
      throw new AppError('Authentication required. Please sign in.', 401, 'UNAUTHORIZED');
    }

    const user = await User.findById(userId);
    if (!user) {
      await clearSessionAndCookie(req, res);
      throw new AppError('User account not found. Please sign in again.', 401, 'UNAUTHORIZED');
    }

    if (!user.active) {
      await clearSessionAndCookie(req, res);
      throw new AppError('Your account has been deactivated. Access denied.', 403, 'ACCOUNT_DISABLED');
    }

    const normalizedEmail = typeof user.email === 'string' ? user.email.toLowerCase().trim() : '';
    if (!normalizedEmail || !env.ADMIN_ALLOWED_EMAILS.includes(normalizedEmail)) {
      await clearSessionAndCookie(req, res);
      logger.warn('[AUTH MIDDLEWARE]: Revoked active session because account email is not in ADMIN_ALLOWED_EMAILS');
      throw new AppError(
        'Access denied. Your account is no longer authorized for administrative access.',
        403,
        'UNAUTHORIZED_ADMIN'
      );
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError('Forbidden. Insufficient role permissions for this operation.', 403, 'FORBIDDEN')
      );
    }

    next();
  };
}

export function requirePermission(...requiredPermissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }

    if (!hasAllPermissions(req.user.role, requiredPermissions)) {
      return next(
        new AppError('Forbidden. You do not possess the required permission.', 403, 'FORBIDDEN')
      );
    }

    next();
  };
}
