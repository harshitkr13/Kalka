import path from 'path';
import fs from 'fs';
import dns from 'dns';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  DEFAULT_PRODUCTION_FRONTEND_ORIGIN,
  normalizeStrictOrigin,
  parseConfiguredOrigins,
} from '../utils/origins';

// Automatically locate and load backend/.env relative to this config directory
const backendEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');

if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
} else if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
} else {
  dotenv.config();
}

// Ensure early DNS configuration for Atlas SRV resolution across all connections
if (process.env.MONGODB_URI?.startsWith('mongodb+srv://')) {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {
    // ignore
  }
}

const optionalEmailWithDefault = (field: string, fallback: string) =>
  z
    .string()
    .optional()
    .transform((val, ctx) => {
      const trimmed = val?.trim();
      const target = trimmed && trimmed.length > 0 ? trimmed : fallback;
      if (/[\r\n\0]/.test(target) || !/^[^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+$/.test(target)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${field} must be a valid email address`,
        });
        return z.NEVER;
      }
      return target;
    });

const isProductionEnv = process.env.NODE_ENV === 'production';

const envSchema = z.object({
  PORT: z.string().default('5000').transform((val) => parseInt(val, 10)),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  MONGODB_URI: z
    .string({
      required_error:
        'MONGODB_URI is required. Please set MONGODB_URI in backend/.env (e.g. MongoDB Atlas connection string)',
      invalid_type_error: 'MONGODB_URI must be a string',
    })
    .min(1, 'MONGODB_URI cannot be empty'),
  CORS_ORIGIN: z
    .string()
    .default(isProductionEnv ? DEFAULT_PRODUCTION_FRONTEND_ORIGIN : 'http://localhost:3000')
    .transform((val, ctx) => {
      try {
        return parseConfiguredOrigins(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : 'Invalid CORS_ORIGIN configuration',
        });
        return z.NEVER;
      }
    }),
  CORS_PREVIEW_ORIGINS: z
    .string()
    .default('')
    .transform((val, ctx) => {
      try {
        return parseConfiguredOrigins(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : 'Invalid CORS_PREVIEW_ORIGINS configuration',
        });
        return z.NEVER;
      }
    }),
  API_PREFIX: z.string().default('/api'),
  RATE_LIMIT_WINDOW_MS: z.string().default('900000').transform((val) => parseInt(val, 10)),
  RATE_LIMIT_MAX: z.string().default('100').transform((val) => parseInt(val, 10)),

  // Phase 4: Google OAuth & Session Security
  GOOGLE_CLIENT_ID: z
    .string({
      required_error: 'GOOGLE_CLIENT_ID is required for admin authentication',
    })
    .min(1, 'GOOGLE_CLIENT_ID cannot be empty'),
  GOOGLE_CLIENT_SECRET: z
    .string({
      required_error: 'GOOGLE_CLIENT_SECRET is required for admin authentication',
    })
    .min(1, 'GOOGLE_CLIENT_SECRET cannot be empty'),
  GOOGLE_CALLBACK_URL: z
    .string()
    .default('http://localhost:5000/api/auth/google/callback'),
  FRONTEND_URL: z
    .string()
    .default(isProductionEnv ? DEFAULT_PRODUCTION_FRONTEND_ORIGIN : 'http://localhost:3000')
    .transform((val, ctx) => {
      try {
        return normalizeStrictOrigin(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : 'Invalid FRONTEND_URL configuration',
        });
        return z.NEVER;
      }
    }),
  SESSION_SECRET: z
    .string({
      required_error: 'SESSION_SECRET is required (minimum 32 characters)',
    })
    .min(32, 'SESSION_SECRET must be at least 32 characters long'),
  ADMIN_ALLOWED_EMAILS: z
    .string()
    .default('')
    .transform((val) =>
      val
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    ),

  // Phase 2C: Transactional Email (Resend)
  EMAIL_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .default('false')
    .transform((val) => val === 'true'),
  EMAIL_API_KEY: z.string().trim().optional().default(''),
  EMAIL_FROM: z.string().trim().optional().default(''),
  NOTIFICATION_RECEIVER_EMAIL: optionalEmailWithDefault(
    'NOTIFICATION_RECEIVER_EMAIL',
    'kalkacomediaconsultancy@gmail.com'
  ),
  EMAIL_REPLY_TO: optionalEmailWithDefault(
    'EMAIL_REPLY_TO',
    'kalkacomediaconsultancy@gmail.com'
  ),
  HR_NOTIFICATION_EMAIL: optionalEmailWithDefault(
    'HR_NOTIFICATION_EMAIL',
    'kalkacomediaconsultancy@gmail.com'
  ),

  // Phase 2D: Private Resume Storage (Cloudflare R2 S3-compatible / disabled by default)
  RESUME_STORAGE_PROVIDER: z
    .enum(['disabled', 'r2', 'memory-test'])
    .optional()
    .default('disabled'),
  R2_ACCOUNT_ID: z.string().trim().optional().default(''),
  R2_ACCESS_KEY_ID: z.string().trim().optional().default(''),
  R2_SECRET_ACCESS_KEY: z.string().trim().optional().default(''),
  R2_BUCKET_NAME: z.string().trim().optional().default(''),

  // Phase 2F: Public CMS Media Storage (Cloudinary / disabled by default)
  MEDIA_STORAGE_PROVIDER: z
    .enum(['disabled', 'cloudinary', 'memory-test'])
    .optional()
    .default('disabled'),
  MEDIA_PERMANENT_DELETE_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .default('false')
    .transform((val) => val === 'true'),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
  CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),
}).superRefine((data, ctx) => {
  if (data.RESUME_STORAGE_PROVIDER === 'memory-test' && data.NODE_ENV === 'production') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['RESUME_STORAGE_PROVIDER'],
      message: 'memory-test storage provider is prohibited in production',
    });
  }

  if (data.MEDIA_STORAGE_PROVIDER === 'memory-test' && data.NODE_ENV !== 'test') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['MEDIA_STORAGE_PROVIDER'],
      message: 'memory-test media storage provider is restricted strictly to isolated test environments (NODE_ENV=test)',
    });
  }

  if (data.RESUME_STORAGE_PROVIDER === 'r2') {
    const requiredR2Fields: Array<['R2_ACCOUNT_ID' | 'R2_ACCESS_KEY_ID' | 'R2_SECRET_ACCESS_KEY' | 'R2_BUCKET_NAME', string]> = [
      ['R2_ACCOUNT_ID', data.R2_ACCOUNT_ID],
      ['R2_ACCESS_KEY_ID', data.R2_ACCESS_KEY_ID],
      ['R2_SECRET_ACCESS_KEY', data.R2_SECRET_ACCESS_KEY],
      ['R2_BUCKET_NAME', data.R2_BUCKET_NAME],
    ];
    for (const [field, val] of requiredR2Fields) {
      if (!val || /[\r\n\0\s]/.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: `${field} is required and must be valid when RESUME_STORAGE_PROVIDER=r2`,
        });
      }
    }
    if (data.R2_ACCOUNT_ID && !/^[a-zA-Z0-9_-]+$/.test(data.R2_ACCOUNT_ID)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['R2_ACCOUNT_ID'],
        message: 'R2_ACCOUNT_ID must contain only alphanumeric, hyphen, or underscore characters',
      });
    }
    if (data.R2_BUCKET_NAME && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(data.R2_BUCKET_NAME)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['R2_BUCKET_NAME'],
        message: 'R2_BUCKET_NAME must be a valid lowercase S3/R2 bucket name (3-63 chars)',
      });
    }
  }

  if (!data.EMAIL_ENABLED) {
    return;
  }

  if (!data.EMAIL_API_KEY || /[\r\n\0\s]/.test(data.EMAIL_API_KEY) || data.EMAIL_API_KEY.length < 10) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_API_KEY'],
      message: 'EMAIL_API_KEY is required and must be valid when EMAIL_ENABLED=true',
    });
  }

  const fromEmailMatch = data.EMAIL_FROM.match(/^(?:[^<>\r\n]+<\s*)?([^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+)\s*>?$/);
  if (!data.EMAIL_FROM || /[\r\n\0]/.test(data.EMAIL_FROM) || !fromEmailMatch) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_FROM'],
      message: 'EMAIL_FROM must be a valid sender address (e.g. "Kalka Co. <notifications@kalkaco.com>") when EMAIL_ENABLED=true',
    });
  }
});

export { envSchema };

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n');
  // eslint-disable-next-line no-console
  console.error(`\n❌ [CONFIGURATION ERROR] Invalid or missing environment variables:\n${issues}\n`);
  process.exit(1);
}

export const env = parsed.data;
