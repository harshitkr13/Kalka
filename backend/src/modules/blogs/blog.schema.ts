import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';

export const blogQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
  category: strictQueryString('category', MAX_SEARCH_LENGTH),
  tag: strictQueryString('tag', MAX_SEARCH_LENGTH),
  search: strictQueryString('search', MAX_SEARCH_LENGTH),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});

export const blogParamsSchema = z.object({
  slug: z.string().min(1, 'Slug is required').trim(),
});
