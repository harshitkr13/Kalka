import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';

export const newsQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
  category: strictQueryString('category', MAX_SEARCH_LENGTH),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});

export const newsParamsSchema = z.object({
  slug: z.string().min(1, 'Slug is required').trim(),
});
