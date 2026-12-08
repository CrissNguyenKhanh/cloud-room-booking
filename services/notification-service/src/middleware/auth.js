import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { hasPermission, normalizeRole } from '../config/rbac.js';

export function createIdentitySessionVerifier(config) {
  if (!config?.identityServiceUrl) return null;
  if (config.nodeEnv === 'test' && !config.enforceLiveSession) return null;

  return {
    async assertActive(userId, requestId, expectedSessionVersion) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.identityTimeoutMs ?? 1500);
      try {
        const response = await fetch(
          `${config.identityServiceUrl.replace(/\/+$/, '')}/internal/v1/users/${userId}/status`,
          {
            headers: {
              'X-Service-Key': config.internalServiceKey,
              ...(requestId ? { 'X-Request-Id': requestId } : {}),
            },
            signal: controller.signal,
          },
        );
        if (!response.ok) {
          if (response.status === 404) {
            throw new ApiError(403, 'ACCOUNT_NOT_AVAILABLE', 'Tài khoản không khả dụng');
          }
          throw new ApiError(
            response.status >= 500 ? 503 : response.status,
            'IDENTITY_CHECK_FAILED',
            'Không thể xác minh phiên đăng nhập',
          );
        }
        const { data } = await response.json();
        if (data.status !== 'ACTIVE') {
          throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
        }
        if (
          expectedSessionVersion !== undefined
          && data.session_version !== undefined
          && Number(expectedSessionVersion) !== Number(data.session_version)
        ) {
          throw new ApiError(401, 'SESSION_REVOKED', 'Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại');
        }
        return data;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(503, 'IDENTITY_CHECK_FAILED', 'Không thể xác minh phiên đăng nhập');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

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

export async function verifyAccessTokenWithSession(token, config, sessionVerifier = null, requestId = null) {
  const user = verifyAccessToken(token, config);
  if (sessionVerifier?.assertActive) {
    const live = await sessionVerifier.assertActive(user.id, requestId, user.sessionVersion);
    return {
      ...user,
      role: normalizeRole(live?.role) ?? user.role,
      status: live?.status ?? user.status,
      sessionVersion: live?.session_version !== undefined ? Number(live.session_version) : user.sessionVersion,
    };
  }
  return user;
}

export const authMiddleware = (config, sessionVerifier = createIdentitySessionVerifier(config)) => async (req, _res, next) => {
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(new ApiError(401, 'AUTH_REQUIRED', 'Yêu cầu JWT hợp lệ'));
  try {
    req.user = await verifyAccessTokenWithSession(token, config, sessionVerifier, req.requestId);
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
