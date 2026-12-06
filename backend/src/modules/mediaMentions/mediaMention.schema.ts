import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  strictPositiveIntQuery,
} from '../../utils/querySafety';

export const mediaMentionQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
  type: z.enum(['quote', 'feature', 'interview', 'mention']).optional(),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});
