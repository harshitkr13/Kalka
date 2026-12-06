import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';

export const caseStudyQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
  industry: strictQueryString('industry', MAX_SEARCH_LENGTH),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});

export const caseStudyParamsSchema = z.object({
  slug: z.string().min(1, 'Slug is required').trim(),
});
