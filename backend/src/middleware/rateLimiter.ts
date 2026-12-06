import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { AppError } from '../utils/appError';

export const apiLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new AppError('Too many requests, please try again later.', 429, 'RATE_LIMIT_EXCEEDED'));
  },
});

export const contactSubmissionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // max 10 submissions per IP per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many inquiry submissions from this address. Please wait a few minutes or contact us directly via email or telephone.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
});

export const careerApplicationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: env.NODE_ENV === 'test' ? 50 : 5, // max 5 application submissions per IP per 15 minutes in production
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many application submissions from this address. Please wait a few minutes before trying again.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
});

export const mediaUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: env.NODE_ENV === 'test' ? 100 : 30, // max 30 uploads per IP per 15 minutes in production
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many media upload requests. Please wait a few minutes before uploading more assets.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
});
