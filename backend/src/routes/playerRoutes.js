import { Router } from 'express';
import {
  verifyCode,
  heartbeat,
  rotateToken,
  getPlayerPlaylist,
  revokePlayer,
} from '../controllers/playerController.js';
import { requireDeviceAuth } from '../middleware/deviceAuthMiddleware.js';
import { requireAdminAuth } from '../middleware/authMiddleware.js';
import { csrfProtection } from '../middleware/securityMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import { verifyPairingCodeSchema } from '../validators/screenValidator.js';
import {
  playerVerifyIpLimiter,
  playerVerifyTargetLimiter,
  playerHeartbeatLimiter,
  playerPlaylistLimiter,
  playerRotateTokenLimiter,
  sensitiveActionLimiter,
} from '../middleware/rateLimiters.js';

const router = Router();

function requireAdminOrDevice(req, res, next) {
  if (req.headers['x-device-token']) {
    return requireDeviceAuth(req, res, next);
  }
  return requireAdminAuth(req, res, (adminErr) => {
    if (!adminErr) {
      return csrfProtection(req, res, next);
    }
    return requireDeviceAuth(req, res, next);
  });
}

router.post(
  '/verify-code',
  playerVerifyIpLimiter,
  playerVerifyTargetLimiter,
  validateBody(verifyPairingCodeSchema),
  verifyCode
);
router.post('/heartbeat', playerHeartbeatLimiter, requireDeviceAuth, heartbeat);
router.post('/rotate-token', playerRotateTokenLimiter, requireDeviceAuth, rotateToken);
router.get('/playlist', playerPlaylistLimiter, requireDeviceAuth, getPlayerPlaylist);
router.post('/revoke', requireAdminOrDevice, sensitiveActionLimiter, revokePlayer);

export default router;
