import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authMiddleware, internalAuth, requirePermission, requireRole } from '../middleware/auth.js';
import { createAuthRateLimiter } from '../middleware/rate-limit.js';
import { PERMISSIONS, ROLES } from '../config/rbac.js';

export function createRoutes({
  controller,
  supportController = null,
  contentController = null,
  pool,
  config,
  repository,
}) {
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
  const forgotPasswordLimiter = createAuthRateLimiter({
    windowMs: config.authRateLimitWindowMs ?? 15 * 60 * 1000,
    maxAttempts: Math.min(config.authRateLimitMax ?? 20, 5),
    enabled: rateLimitEnabled,
    keyFn: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `forgot:${req.ip || 'unknown'}:${email}`;
    },
  });
  const resetPasswordLimiter = createAuthRateLimiter({
    windowMs: config.authRateLimitWindowMs ?? 15 * 60 * 1000,
    maxAttempts: config.authRateLimitMax ?? 20,
    enabled: rateLimitEnabled,
    keyFn: (req) => `reset:${req.ip || 'unknown'}`,
  });

  router.get('/health', (_req, res) => res.json({ status: 'ok', service: config.serviceName }));
  router.get('/ready', asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ready', service: config.serviceName });
  }));

  router.get('/api/v1/settings/public', asyncHandler(controller.publicSettings));

  router.post('/api/v1/auth/register', registerLimiter, asyncHandler(controller.register));
  router.post('/api/v1/auth/login', loginLimiter, asyncHandler(controller.login));
  router.get('/api/v1/auth/google/status', asyncHandler(controller.googleStatus));
  router.get('/api/v1/auth/google/url', loginLimiter, asyncHandler(controller.googleUrl));
  router.post('/api/v1/auth/google/callback', loginLimiter, asyncHandler(controller.googleCallback));
  router.post('/api/v1/auth/google', loginLimiter, asyncHandler(controller.googleTokenLogin));
  router.post('/api/v1/auth/forgot-password', forgotPasswordLimiter, asyncHandler(controller.forgotPassword));
  router.post('/api/v1/auth/reset-password', resetPasswordLimiter, asyncHandler(controller.resetPassword));

  router.get('/api/v1/avatars/:fileKey', asyncHandler(controller.serveLocalAvatar));

  router.get('/api/v1/users/me', auth, requirePermission(PERMISSIONS.PROFILE_READ), asyncHandler(controller.me));
  router.patch('/api/v1/users/me', auth, requirePermission(PERMISSIONS.PROFILE_UPDATE), asyncHandler(controller.updateMe));
  router.post('/api/v1/users/me/avatar', auth, requirePermission(PERMISSIONS.PROFILE_UPDATE), asyncHandler(controller.uploadMyAvatar));
  router.delete('/api/v1/users/me/avatar', auth, requirePermission(PERMISSIONS.PROFILE_UPDATE), asyncHandler(controller.removeMyAvatar));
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

  if (supportController) {
    router.post('/api/v1/support/tickets', auth, requireRole(ROLES.CUSTOMER), asyncHandler(supportController.create));
    router.get('/api/v1/support/tickets/mine', auth, requireRole(ROLES.CUSTOMER), asyncHandler(supportController.listMine));
    router.get('/api/v1/support/tickets', auth, requirePermission(PERMISSIONS.SUPPORT_MANAGE), asyncHandler(supportController.listStaff));
    router.get('/api/v1/support/unread-count', auth, asyncHandler(supportController.unreadSummary));
    router.get('/api/v1/support/tickets/:id', auth, asyncHandler(supportController.getDetail));
    router.get('/api/v1/support/tickets/:id/messages', auth, asyncHandler(supportController.listMessages));
    router.post('/api/v1/support/tickets/:id/read', auth, asyncHandler(supportController.markRead));
    router.post('/api/v1/support/tickets/:id/claim', auth, requirePermission(PERMISSIONS.SUPPORT_MANAGE), asyncHandler(supportController.claim));
    router.post('/api/v1/support/tickets/:id/messages', auth, asyncHandler(supportController.reply));
    router.patch('/api/v1/support/tickets/:id/status', auth, requirePermission(PERMISSIONS.SUPPORT_MANAGE), asyncHandler(supportController.updateStatus));
    router.post('/api/v1/support/tickets/:id/close', auth, asyncHandler(supportController.close));
  }

  if (contentController) {
    router.get('/api/v1/faqs', asyncHandler(contentController.listPublicFaqs));
    router.get('/api/v1/contents', asyncHandler(contentController.listPublicContents));
    router.get('/api/v1/admin/faqs', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.listAdminFaqs));
    router.post('/api/v1/admin/faqs', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.createFaq));
    router.patch('/api/v1/admin/faqs/:id', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.updateFaq));
    router.delete('/api/v1/admin/faqs/:id', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.deleteFaq));
    router.get('/api/v1/admin/contents', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.listAdminContents));
    router.post('/api/v1/admin/contents', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.createContent));
    router.patch('/api/v1/admin/contents/:id', ...admin, requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(contentController.updateContent));
  }

  router.get('/internal/v1/users/:id/status', internalAuth(config), asyncHandler(controller.internalStatus));
  router.get('/internal/v1/staff/housekeeping', internalAuth(config), asyncHandler(controller.internalHousekeepingStaff));
  return router;
}
