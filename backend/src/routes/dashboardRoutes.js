import { Router } from 'express';
import { getDashboardSummary } from '../controllers/dashboardController.js';
import { requireAdminAuth } from '../middleware/authMiddleware.js';
import { adminApiLimiter } from '../middleware/rateLimiters.js';

const router = Router();

router.get('/summary', requireAdminAuth, adminApiLimiter, getDashboardSummary);

export default router;
