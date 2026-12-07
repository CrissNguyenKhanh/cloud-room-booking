import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { hasPermission, normalizeRole } from '../config/rbac.js';

export function verifyAccessToken(token, config) {
  if (typeof token !== 'string' || token.length === 0) throw new Error('Missing token');
  const claims = jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  });
  if (!claims || typeof claims !== 'object' || typeof claims.sub !== 'string' || claims.sub.length === 0) {
    throw new Error('Missing subject');
  }
  const role = normalizeRole(claims.role);
  if (!role) {
    throw new Error('Invalid role');
  }
  if (claims.status !== 'ACTIVE') {
    throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
  }
  return {
    id: claims.sub,
    role,
    status: claims.status,
    sessionVersion: claims.sv === undefined ? 1 : Number(claims.sv),
  };
}

export const authMiddleware = (config) => (req, _res, next) => {
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu JWT hợp lệ'));
  try {
    req.user = verifyAccessToken(token, config);
    next();
  } catch (error) {
    if (error instanceof ApiError) return next(error);
    next(new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ hoặc đã hết hạn'));
  }
};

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

export const internalAuth = (config) => (req, _res, next) => {
  const supplied = req.get('X-Service-Key') || '';
  const expected = config.internalServiceKey;
  const valid = supplied.length === expected.length && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
  valid ? next() : next(new ApiError(401, 'INVALID_SERVICE_KEY', 'Service key không hợp lệ'));
};
