import { Router } from 'express';
import {
  createPlaylist,
  listPlaylists,
  getPlaylistById,
  updatePlaylist,
  deletePlaylist,
  addPlaylistItem,
  removePlaylistItem,
  reorderPlaylistItems,
  assignPlaylistToScreens,
} from '../controllers/playlistController.js';
import { requireAdminAuth } from '../middleware/authMiddleware.js';
import { csrfProtection } from '../middleware/securityMiddleware.js';
import { adminApiLimiter, sensitiveActionLimiter } from '../middleware/rateLimiters.js';
import { validateBody, validateObjectIdParam } from '../middleware/validateMiddleware.js';
import {
  createPlaylistSchema,
  updatePlaylistSchema,
  addPlaylistItemSchema,
  reorderPlaylistSchema,
  assignPlaylistSchema,
} from '../validators/playlistValidator.js';

const router = Router();

router.use(requireAdminAuth, csrfProtection, adminApiLimiter);

router.post('/', validateBody(createPlaylistSchema), createPlaylist);
router.get('/', listPlaylists);
router.get('/:id', validateObjectIdParam('id'), getPlaylistById);
router.patch('/:id', validateObjectIdParam('id'), validateBody(updatePlaylistSchema), updatePlaylist);
router.delete('/:id', sensitiveActionLimiter, validateObjectIdParam('id'), deletePlaylist);
router.post('/:id/items', validateObjectIdParam('id'), validateBody(addPlaylistItemSchema), addPlaylistItem);
router.delete('/:id/items/:contentId', validateObjectIdParam('id', 'contentId'), removePlaylistItem);
router.patch('/:id/reorder', validateObjectIdParam('id'), validateBody(reorderPlaylistSchema), reorderPlaylistItems);
router.patch('/:id/assign', validateObjectIdParam('id'), validateBody(assignPlaylistSchema), assignPlaylistToScreens);

export default router;
