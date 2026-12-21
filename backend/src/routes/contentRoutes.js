import { Router } from 'express';
import {
  uploadContent,
  listContent,
  getContentById,
  updateContent,
  deleteContent,
} from '../controllers/contentController.js';
import { requireAdminAuth } from '../middleware/authMiddleware.js';
import { csrfProtection } from '../middleware/securityMiddleware.js';
import { limitConcurrentUploads, uploadMediaSingle } from '../middleware/uploadMiddleware.js';
import {
  adminApiLimiter,
  sensitiveActionLimiter,
  uploadLimiter,
} from '../middleware/rateLimiters.js';
import {
  validateBody,
  validateObjectIdParam,
  validateQuery,
} from '../middleware/validateMiddleware.js';
import { listContentQuerySchema, updateContentSchema } from '../validators/contentValidator.js';

const router = Router();

router.use(requireAdminAuth, csrfProtection);

router.post('/upload', uploadLimiter, limitConcurrentUploads, uploadMediaSingle, uploadContent);
router.get('/', adminApiLimiter, validateQuery(listContentQuerySchema), listContent);
router.get('/:id', adminApiLimiter, validateObjectIdParam('id'), getContentById);
router.patch('/:id', adminApiLimiter, validateObjectIdParam('id'), validateBody(updateContentSchema), updateContent);
router.delete('/:id', sensitiveActionLimiter, validateObjectIdParam('id'), deleteContent);

export default router;
