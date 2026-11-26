import { z } from 'zod';
import { AppError } from './appError';

export const MAX_SEARCH_LENGTH = 100;
export const MAX_PAGE_LIMIT = 100;
export const MAX_PAGE_NUMBER = 10000;
export const DEFAULT_ADMIN_PAGE = 1;
export const DEFAULT_ADMIN_LIMIT = 20;

const POSITIVE_INT_REGEX = /^\d+$/;

/**
 * Escapes all RegExp metacharacters so user search queries are treated strictly as literal text.
 */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Safely converts user-supplied search/filter text into a case-insensitive literal RegExp.
 * Rejects non-string values (e.g. MongoDB query operator objects) and oversized inputs.
 */
export function buildSafeSearchRegex(
  raw: unknown,
  fieldName = 'search',
  maxLength = MAX_SEARCH_LENGTH
): RegExp | null {
  if (raw === undefined || raw === null) {
    return null;
  }

  if (typeof raw !== 'string') {
    throw AppError.validation('Invalid search query parameter', [
      { field: fieldName, message: `${fieldName} must be a string` },
    ]);
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.length > maxLength) {
    throw AppError.validation('Search query exceeds maximum allowed length', [
      {
        field: fieldName,
        message: `${fieldName} must not exceed ${maxLength} characters`,
      },
    ]);
  }

  return new RegExp(escapeRegex(trimmed), 'i');
}

/**
 * Validates and resolves a requested sort field against an explicit resource allowlist.
 */
export function resolveAllowedSortField<T extends string>(
  requestedSort: string | undefined,
  allowedFields: readonly T[],
  defaultField: T
): T {
  if (!requestedSort) {
    return defaultField;
  }

  const normalized = requestedSort.trim();
  if (!normalized) {
    return defaultField;
  }

  if (!(allowedFields as readonly string[]).includes(normalized)) {
    throw AppError.validation('Invalid sort parameter', [
      {
        field: 'sort',
        message: `Unsupported sort field '${normalized}'. Allowed values: ${allowedFields.join(', ')}`,
      },
    ]);
  }

  return normalized as T;
}

/**
 * Strict positive integer parser for query pagination parameters (`page` and `limit`).
 * Rejects NaN, Infinity, floats, zero, negative numbers, and non-numeric strings cleanly.
 */
export function strictPositiveIntQuery(options: {
  field: string;
  defaultValue?: number;
  min?: number;
  max: number;
}) {
  const min = options.min ?? 1;
  return z
    .any()
    .optional()
    .transform((val, ctx): number | undefined => {
      if (val === undefined || val === null || val === '') {
        return options.defaultValue;
      }

      if (typeof val !== 'string') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${options.field} must be a positive integer`,
        });
        return z.NEVER;
      }

      const trimmed = val.trim();
      if (!POSITIVE_INT_REGEX.test(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${options.field} must be a positive integer`,
        });
        return z.NEVER;
      }

      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < min || parsed > options.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${options.field} must be an integer between ${min} and ${options.max}`,
        });
        return z.NEVER;
      }

      return parsed;
    });
}

/**
 * Strict string query filter validator rejecting MongoDB operator objects or arrays.
 */
export function strictQueryString(field: string, maxLength = MAX_SEARCH_LENGTH) {
  return z
    .any()
    .optional()
    .transform((val, ctx): string | undefined => {
      if (val === undefined || val === null || val === '') {
        return undefined;
      }

      if (typeof val !== 'string') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${field} must be a string`,
        });
        return z.NEVER;
      }

      const trimmed = val.trim();
      if (!trimmed) {
        return undefined;
      }

      if (trimmed.length > maxLength) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${field} must not exceed ${maxLength} characters`,
        });
        return z.NEVER;
      }

      return trimmed;
    });
}
