import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  strictPositiveIntQuery,
} from '../../utils/querySafety';

export const awardQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
  year: strictPositiveIntQuery({ field: 'year', min: 1900, max: 2100 }),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});
