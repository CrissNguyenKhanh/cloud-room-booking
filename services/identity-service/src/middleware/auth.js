import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { hasPermission, normalizeRole } from '../config/rbac.js';

/**
 * Verifies a Bearer JWT token and enforces live database status + session_version.
 */
export async function verifyJwtTokenAndSession(token, config, repository = null) {
  if (typeof token !== 'string' || !token) {
    throw new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu JWT hợp lệ');
  }

  let claims;
  try {
    claims = jwt.verify(token, config.jwtSecret, {
      algorithms: ['HS256'],
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ hoặc đã hết hạn');
  }

  if (!claims || typeof claims.sub !== 'string' || !claims.sub) {
    throw new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ hoặc đã hết hạn');
  }

  const normalizedClaimRole = normalizeRole(claims.role);
  if (!normalizedClaimRole) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Vai trò trong JWT không hợp lệ');
  }

  if (claims.status !== 'ACTIVE') {
    throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
  }

  const tokenSessionVersion = claims.sv === undefined ? 1 : Number(claims.sv);
  if (!Number.isInteger(tokenSessionVersion) || tokenSessionVersion < 1) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Phiên đăng nhập trong JWT không hợp lệ');
  }

  let resolvedRole = normalizedClaimRole;
  let resolvedStatus = claims.status;
  let resolvedSessionVersion = tokenSessionVersion;

  if (repository?.findAuthStateById) {
    const account = await repository.findAuthStateById(claims.sub);
    if (!account) {
      throw new ApiError(401, 'INVALID_TOKEN', 'Phiên đăng nhập không còn hợp lệ');
    }
    if (account.status !== 'ACTIVE') {
      throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
    }
    const currentSv = Number(account.session_version ?? 1);
    if (tokenSessionVersion !== currentSv) {
      throw new ApiError(401, 'SESSION_REVOKED', 'Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại');
    }
    resolvedRole = normalizeRole(account.role) ?? normalizedClaimRole;
    resolvedStatus = account.status;
    resolvedSessionVersion = currentSv;
  }

  return {
    id: claims.sub,
    role: resolvedRole,
    status: resolvedStatus,
    sessionVersion: resolvedSessionVersion,
  };
}

/**
 * Verifies the Bearer JWT, enforces active status and checks live database
 * account state / session_version when repository lookup is available.
 */
export function authMiddleware(config, repository = null) {
  return async (req, _res, next) => {
    const [scheme, token] = (req.get('Authorization') || '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu JWT hợp lệ'));
    }

    try {
      req.user = await verifyJwtTokenAndSession(token, config, repository);
      next();
    } catch (error) {
      if (error instanceof ApiError) return next(error);
      next(new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ hoặc đã hết hạn'));
    }
  };
}

export const authenticate = authMiddleware;

export function requireRole(role) {
  const expected = normalizeRole(role);
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    }
    const actual = normalizeRole(req.user.role);
    if (!expected || actual !== expected) {
      return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
    }
    return next();
  };
}

export function requireAnyRole(roles) {
  const allowed = new Set(roles.map((role) => normalizeRole(role)).filter(Boolean));
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    }
    const actual = normalizeRole(req.user.role);
    if (!actual || !allowed.has(actual)) {
      return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
    }
    return next();
  };
}

export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    }
    if (!hasPermission(req.user.role, permission)) {
      return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
    }
    return next();
  };
}

export function requireOwnership(resolveOwnerId, { allowRoles = [] } = {}) {
  const elevated = new Set(allowRoles.map((role) => normalizeRole(role)).filter(Boolean));
  return async (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu xác thực'));
    }
    const actualRole = normalizeRole(req.user.role);
    if (actualRole && elevated.has(actualRole)) {
      return next();
    }
    try {
      const ownerId = await resolveOwnerId(req);
      if (ownerId && ownerId === req.user.id) {
        return next();
      }
      return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập tài nguyên này'));
    } catch (error) {
      return next(error);
    }
  };
}

export function internalAuth(config) {
  return (req, _res, next) => {
    const supplied = req.get('X-Service-Key') || '';
    const expected = config.internalServiceKey;
    const valid = supplied.length === expected.length && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
    valid ? next() : next(new ApiError(401, 'INVALID_SERVICE_KEY', 'Service key không hợp lệ'));
  };
}
