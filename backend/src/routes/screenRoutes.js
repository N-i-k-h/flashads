import { Router } from 'express';
import {
  createScreen,
  listScreens,
  getScreenById,
  updateScreen,
  deleteScreen,
  generateScreenCode,
  revokeScreen,
} from '../controllers/screenController.js';
import { requireAdminAuth } from '../middleware/authMiddleware.js';
import { csrfProtection } from '../middleware/securityMiddleware.js';
import { adminApiLimiter, sensitiveActionLimiter } from '../middleware/rateLimiters.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../middleware/validateMiddleware.js';
import {
  createScreenSchema,
  listScreensQuerySchema,
  updateScreenSchema,
} from '../validators/screenValidator.js';

const router = Router();

router.use(requireAdminAuth, csrfProtection, adminApiLimiter);

router.post('/', validateBody(createScreenSchema), createScreen);
router.get('/', validateQuery(listScreensQuerySchema), listScreens);
router.get('/:id', validateObjectIdParam('id'), getScreenById);
router.patch('/:id', validateObjectIdParam('id'), validateBody(updateScreenSchema), updateScreen);
router.delete('/:id', sensitiveActionLimiter, validateObjectIdParam('id'), deleteScreen);
router.post('/:id/generate-code', sensitiveActionLimiter, validateObjectIdParam('id'), generateScreenCode);
router.post('/:id/revoke', sensitiveActionLimiter, validateObjectIdParam('id'), revokeScreen);

export default router;
