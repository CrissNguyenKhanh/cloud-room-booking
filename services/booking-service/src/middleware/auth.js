import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { hasPermission, normalizeRole } from '../config/rbac.js';

export function authMiddleware(config, identityClient = null) {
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
      if (!role) throw new Error('Invalid role');
      if (claims.status !== 'ACTIVE') return next(new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa'));

      const tokenSessionVersion = claims.sv === undefined ? 1 : Number(claims.sv);
      if (!Number.isInteger(tokenSessionVersion) || tokenSessionVersion < 1) {
        return next(new ApiError(401, 'INVALID_TOKEN', 'Phiên đăng nhập trong JWT không hợp lệ'));
      }

      let resolvedRole = role;
      let resolvedStatus = claims.status;
      let resolvedSessionVersion = tokenSessionVersion;
      let verifiedIdentity = null;

      if (identityClient?.assertActive && (config.nodeEnv !== 'test' || config.enforceLiveSession)) {
        const live = await identityClient.assertActive(
          claims.sub,
          req.requestId,
          claims.sv !== undefined ? tokenSessionVersion : undefined,
        );
        if (live?.role) resolvedRole = normalizeRole(live.role) ?? resolvedRole;
        if (live?.status) resolvedStatus = live.status;
        if (live?.session_version !== undefined) resolvedSessionVersion = Number(live.session_version);
        verifiedIdentity = live
          ? {
              ...live,
              id: live.id ?? claims.sub,
              role: resolvedRole,
              status: resolvedStatus,
              session_version: resolvedSessionVersion,
            }
          : null;
      }

      req.verifiedIdentity = verifiedIdentity;
      req.user = {
        id: claims.sub,
        role: resolvedRole,
        status: resolvedStatus,
        sessionVersion: resolvedSessionVersion,
      };
      next();
    } catch (error) {
      if (error instanceof ApiError) return next(error);
      if (error?.transient) {
        return next(new ApiError(503, 'IDENTITY_CHECK_FAILED', 'Không thể xác minh phiên đăng nhập vào lúc này'));
      }
      next(new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ hoặc đã hết hạn'));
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

export const requireRoles = (...roles) => requireAnyRole(roles);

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
