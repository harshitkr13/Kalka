import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';

export const careerQuerySchema = z.object({
  department: strictQueryString('department', MAX_SEARCH_LENGTH),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});

export const careerParamsSchema = z.object({
  slug: z.string().min(1, 'Slug is required').trim(),
});
