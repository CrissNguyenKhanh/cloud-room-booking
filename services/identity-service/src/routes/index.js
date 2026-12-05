import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authMiddleware, internalAuth, requirePermission, requireRole } from '../middleware/auth.js';
import { createAuthRateLimiter } from '../middleware/rate-limit.js';
import { PERMISSIONS, ROLES } from '../config/rbac.js';

export function createRoutes({ controller, pool, config, repository }) {
  const router = Router();
  const auth = authMiddleware(config, repository);
  const admin = [auth, requireRole(ROLES.ADMIN)];

  const rateLimitEnabled = config.authRateLimitEnabled ?? config.nodeEnv !== 'test';
  const loginLimiter = createAuthRateLimiter({
    windowMs: config.authRateLimitWindowMs ?? 15 * 60 * 1000,
    maxAttempts: config.authRateLimitMax ?? 20,
    enabled: rateLimitEnabled,
    keyFn: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `${req.ip || 'unknown'}:${email}`;
    },
  });
  const registerLimiter = createAuthRateLimiter({
    windowMs: config.authRateLimitWindowMs ?? 15 * 60 * 1000,
    maxAttempts: config.authRateLimitMax ?? 20,
    enabled: rateLimitEnabled,
    keyFn: (req) => `register:${req.ip || 'unknown'}`,
  });

  router.get('/health', (_req, res) => res.json({ status: 'ok', service: config.serviceName }));
  router.get('/ready', asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ready', service: config.serviceName });
  }));

  router.get('/api/v1/settings/public', asyncHandler(controller.publicSettings));

  router.post('/api/v1/auth/register', registerLimiter, asyncHandler(controller.register));
  router.post('/api/v1/auth/login', loginLimiter, asyncHandler(controller.login));

  router.get('/api/v1/users/me', auth, requirePermission(PERMISSIONS.PROFILE_READ), asyncHandler(controller.me));
  router.patch('/api/v1/users/me', auth, requirePermission(PERMISSIONS.PROFILE_UPDATE), asyncHandler(controller.updateMe));
  router.patch('/api/v1/users/me/password', auth, requirePermission(PERMISSIONS.PROFILE_UPDATE), loginLimiter, asyncHandler(controller.changeMyPassword));

  router.get('/api/v1/admin/dashboard', ...admin, requirePermission(PERMISSIONS.DASHBOARD_READ), asyncHandler(controller.dashboard));
  router.get('/api/v1/admin/users', ...admin, requirePermission(PERMISSIONS.USERS_READ), asyncHandler(controller.list));
  router.get('/api/v1/admin/users/:id', ...admin, requirePermission(PERMISSIONS.USERS_READ), asyncHandler(controller.getUser));
  router.patch('/api/v1/admin/users/:id/status', ...admin, requirePermission(PERMISSIONS.USERS_MANAGE), asyncHandler(controller.updateStatus));
  router.patch('/api/v1/admin/users/:id/role', ...admin, requirePermission(PERMISSIONS.ROLES_MANAGE), asyncHandler(controller.updateRole));
  router.post('/api/v1/admin/staff', ...admin, requirePermission(PERMISSIONS.STAFF_CREATE), asyncHandler(controller.createStaff));
  router.patch('/api/v1/admin/staff/:id', ...admin, requirePermission(PERMISSIONS.STAFF_MANAGE), asyncHandler(controller.updateStaff));
  router.get('/api/v1/admin/audit-logs', ...admin, requirePermission(PERMISSIONS.AUDIT_READ), asyncHandler(controller.listAuditLogs));
  router.get('/api/v1/admin/settings', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(controller.listAdminSettings));
  router.patch('/api/v1/admin/settings', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(controller.updateAdminSettings));

  router.get('/internal/v1/users/:id/status', internalAuth(config), asyncHandler(controller.internalStatus));
  return router;
}
