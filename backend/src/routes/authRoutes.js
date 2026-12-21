import { Router } from 'express';
import {
  login,
  refreshSession,
  logout,
  getMe,
  updateProfile,
  forgotPassword,
  resetPassword,
} from '../controllers/authController.js';
import { requireAdminAuth } from '../middleware/authMiddleware.js';
import { csrfProtection } from '../middleware/securityMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import {
  authLoginLimiter,
  authRefreshLimiter,
  authPasswordResetLimiter,
  authMeLimiter,
} from '../middleware/rateLimiters.js';
import {
  loginSchema,
  updateProfileSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validators/authValidator.js';

const router = Router();

router.post('/login', authLoginLimiter, validateBody(loginSchema), login);
router.post('/refresh', authRefreshLimiter, refreshSession);
router.post('/forgot-password', authPasswordResetLimiter, validateBody(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', authPasswordResetLimiter, validateBody(resetPasswordSchema), resetPassword);
router.post('/logout', requireAdminAuth, csrfProtection, logout);
router.get('/me', requireAdminAuth, authMeLimiter, getMe);
router.patch('/me', requireAdminAuth, csrfProtection, authMeLimiter, validateBody(updateProfileSchema), updateProfile);

export default router;
