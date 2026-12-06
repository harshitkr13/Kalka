import { Router } from 'express';
import { authController } from './auth.controller';
import { authenticate } from '../../middleware/auth';
import { csrfOriginProtection } from '../../middleware/csrf';

const router = Router();

// Enforce non-cacheable responses for all authentication endpoints
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});

// OAuth initiation & callback
router.get('/google', authController.initiateGoogleAuth);
router.get('/google/callback', authController.handleGoogleCallback);

// Authenticated session check
router.get('/me', authenticate, authController.getCurrentUser);

// Invalidate session (CSRF protected against cross-site logout)
router.post('/logout', csrfOriginProtection, authController.logout);

export const authRoutes = router;
