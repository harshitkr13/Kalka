import { Router } from 'express';
import {
  getCareers,
  getCareerBySlug,
  parseResumeMultipart,
  submitCareerApplication,
} from './career.controller';
import { validateRequest } from '../../middleware/validate';
import { careerQuerySchema, careerParamsSchema } from './career.schema';
import { careerApplicationLimiter } from '../../middleware/rateLimiter';

const router = Router();

router.get('/', validateRequest({ query: careerQuerySchema }), getCareers);
router.get('/:slug', validateRequest({ params: careerParamsSchema }), getCareerBySlug);
router.post(
  '/:slug/apply',
  careerApplicationLimiter,
  validateRequest({ params: careerParamsSchema }),
  parseResumeMultipart,
  submitCareerApplication
);

export const careerRoutes = router;
