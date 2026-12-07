import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { hasPermission, normalizeRole } from '../config/rbac.js';

export function authMiddleware(config, identityClient) {
  return async (req, _res, next) => {
    const [scheme, token] = (req.get('Authorization') || '').split(' ');
    if (scheme !== 'Bearer' || !token) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu JWT hợp lệ'));
    try {
      const claims = jwt.verify(token, config.jwtSecret, {
        algorithms: ['HS256'],
        issuer: config.jwtIssuer,
        audience: config.jwtAudience,
      });
      if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('Missing subject');
      const role = normalizeRole(claims.role);
      if (claims.role === 'GUEST') return next(new ApiError(403, 'FORBIDDEN', 'Vai trò không có quyền truy cập'));
      if (!role) throw new Error('Invalid role');
      if (claims.status !== 'ACTIVE') return next(new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa'));
      const sessionVersion = claims.sv ?? 1;
      if (!Number.isSafeInteger(sessionVersion) || sessionVersion < 1) throw new Error('Invalid session version');
      req.user = {
        id: claims.sub,
        role,
        status: claims.status,
        sessionVersion,
      };
    } catch (error) {
      if (error instanceof ApiError) return next(error);
      return next(new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ hoặc đã hết hạn'));
    }
    if (!identityClient) return next();
    try {
      const profile = await identityClient.assertActive(req.user.id, req.requestId, req.user.sessionVersion);
      if (normalizeRole(profile.role) !== req.user.role || profile.id !== req.user.id) {
        return next(new ApiError(401, 'SESSION_REVOKED', 'Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại'));
      }
      req.verifiedIdentity = profile;
      return next();
    } catch (error) {
      return next(error instanceof ApiError ? error : new ApiError(503, 'IDENTITY_CHECK_FAILED', 'Không thể xác minh tài khoản'));
    }
  };
}

export const authenticate = authMiddleware;

export const requireRole = (role) => {
  const expected = normalizeRole(role);
  return (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    return expected && normalizeRole(req.user.role) === expected
      ? next()
      : next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
  };
};

export const requireAnyRole = (roles) => {
  const allowed = new Set(roles.map((role) => normalizeRole(role)).filter(Boolean));
  return (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    const actual = normalizeRole(req.user.role);
    return actual && allowed.has(actual)
      ? next()
      : next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
  };
};

export const requirePermission = (permission) => (req, _res, next) => {
  if (!req.user) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
  return hasPermission(req.user.role, permission)
    ? next()
    : next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
};

export const requireOwnership = (resolveOwnerId, { allowRoles = [] } = {}) => {
  const elevated = new Set(allowRoles.map((role) => normalizeRole(role)).filter(Boolean));
  return async (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    const actual = normalizeRole(req.user.role);
    if (actual && elevated.has(actual)) return next();
    try {
      const ownerId = await resolveOwnerId(req);
      if (ownerId && ownerId === req.user.id) return next();
      return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập tài nguyên này'));
    } catch (error) {
      return next(error);
    }
  };
};

export const internalAuth = (config) => (req, _res, next) => {
  const supplied = req.get('X-Service-Key') || '';
  const expected = config.internalServiceKey;
  const valid = supplied.length === expected.length && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
  valid ? next() : next(new ApiError(401, 'INVALID_SERVICE_KEY', 'Service key không hợp lệ'));
};
