import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  strictPositiveIntQuery,
} from '../../utils/querySafety';

export const serviceQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});

export const serviceParamsSchema = z.object({
  slug: z.string().min(1, 'Slug is required').trim(),
});
