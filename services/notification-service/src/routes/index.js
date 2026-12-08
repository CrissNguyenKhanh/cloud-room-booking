import { Router } from 'express';
import { authMiddleware, internalAuth, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../config/rbac.js';
import { asyncHandler } from '../utils/errors.js';

export function createRoutes({ controller, pool, config, sessionVerifier = undefined }) {
  const router = Router();
  const auth = authMiddleware(config, sessionVerifier);

  router.get('/health', (_req, res) => res.json({ status: 'ok', service: config.serviceName }));
  router.get('/ready', asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ready', service: config.serviceName });
  }));

  router.post('/internal/v1/events', internalAuth(config), asyncHandler(controller.receive));

  router.get(
    '/api/v1/notifications',
    auth,
    requirePermission(PERMISSIONS.NOTIFICATIONS_READ),
    asyncHandler(controller.list),
  );
  router.get(
    '/api/v1/notifications/unread-count',
    auth,
    requirePermission(PERMISSIONS.NOTIFICATIONS_READ),
    asyncHandler(controller.unreadCount),
  );
  router.patch(
    '/api/v1/notifications/read-all',
    auth,
    requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
    asyncHandler(controller.markAllRead),
  );
  router.patch(
    '/api/v1/notifications/:id/read',
    auth,
    requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
    asyncHandler(controller.markRead),
  );

  return router;
}
