import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { ApiError } from '../utils/errors.js';

const ALLOWED_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 2000;

function signHmac(data, secret) {
  return crypto
    .createHmac('sha256', `cloudstay-google-oauth:${secret}`)
    .update(data)
    .digest('base64url');
}

function sanitizeInternalRedirect(target) {
  if (typeof target !== 'string') return '/';
  const trimmed = target.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/';
  }
  return trimmed;
}

function safeHttpsPicture(picture) {
  if (typeof picture !== 'string' || !picture.trim()) return null;
  try {
    const url = new URL(picture.trim());
    return url.protocol === 'https:' && url.href.length <= 500 ? url.href : null;
  } catch {
    return null;
  }
}

export function createGoogleOAuthAdapter(config, { oauthClient = null } = {}) {
  const googleCfg = config?.google;
  const clientId = googleCfg?.clientId ?? null;
  const clientSecret = googleCfg?.clientSecret ?? null;
  const redirectUri =
    googleCfg?.redirectUri ?? `${String(config?.frontendOrigin ?? 'http://localhost:5173').replace(/\/+$/, '')}/auth/google/callback`;

  if (!clientId) {
    return {
      enabled: false,
      mode: null,
      clientId: null,
    };
  }

  const client = oauthClient ?? new OAuth2Client(clientId, clientSecret || undefined, redirectUri);
  const pendingNonces = new Map();

  function pruneExpiredNonces(now) {
    for (const [nonce, exp] of pendingNonces.entries()) {
      if (exp <= now) pendingNonces.delete(nonce);
    }
    while (pendingNonces.size > MAX_PENDING_STATES) {
      const oldestKey = pendingNonces.keys().next().value;
      if (!oldestKey) break;
      pendingNonces.delete(oldestKey);
    }
  }

  function createState({ redirectTo = '/', mode = 'login', clientNonce = null } = {}) {
    const now = Date.now();
    pruneExpiredNonces(now);
    const nonce = crypto.randomBytes(16).toString('base64url');
    const exp = now + STATE_TTL_MS;
    pendingNonces.set(nonce, exp);

    const payload = {
      nonce,
      mode: mode === 'register' ? 'register' : 'login',
      redirectTo: sanitizeInternalRedirect(redirectTo),
      cn: typeof clientNonce === 'string' && clientNonce.length >= 8 ? clientNonce.slice(0, 128) : null,
      exp,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = signHmac(encoded, config.jwtSecret);
    return `${encoded}.${sig}`;
  }

  function verifyState(stateToken, expectedClientNonce = null) {
    if (typeof stateToken !== 'string' || !stateToken.includes('.')) {
      throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Phiên xác thực Google không hợp lệ');
    }
    const [encoded, sig] = stateToken.split('.', 2);
    if (!encoded || !sig) {
      throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Phiên xác thực Google không hợp lệ');
    }
    const expectedSig = signHmac(encoded, config.jwtSecret);
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Chữ ký phiên Google OAuth không hợp lệ');
    }

    let payload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    } catch {
      throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Phiên xác thực Google không hợp lệ');
    }

    const now = Date.now();
    if (!payload?.nonce || typeof payload.exp !== 'number' || payload.exp <= now) {
      throw new ApiError(400, 'EXPIRED_OAUTH_STATE', 'Phiên xác thực Google đã hết hạn, vui lòng thử lại');
    }

    if (payload.cn && expectedClientNonce && payload.cn !== expectedClientNonce) {
      throw new ApiError(400, 'INVALID_OAUTH_STATE', 'Phiên trình duyệt không khớp với yêu cầu Google OAuth');
    }

    if (!pendingNonces.has(payload.nonce)) {
      throw new ApiError(400, 'EXPIRED_OAUTH_STATE', 'Phiên đăng nhập Google đã được sử dụng hoặc hết hạn');
    }
    pendingNonces.delete(payload.nonce);

    return {
      mode: payload.mode === 'register' ? 'register' : 'login',
      redirectTo: sanitizeInternalRedirect(payload.redirectTo),
    };
  }

  async function verifyIdToken(idToken) {
    if (typeof idToken !== 'string' || !idToken.trim()) {
      throw new ApiError(400, 'INVALID_GOOGLE_CREDENTIAL', 'Thiếu mã xác thực Google');
    }

    let ticket;
    try {
      ticket = await client.verifyIdToken({
        idToken: idToken.trim(),
        audience: clientId,
      });
    } catch {
      throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Mã xác thực Google không hợp lệ hoặc đã hết hạn');
    }

    const claims = typeof ticket?.getPayload === 'function' ? ticket.getPayload() : ticket;
    if (!claims || typeof claims !== 'object') {
      throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Không thể đọc thông tin tài khoản Google');
    }
    if (!ALLOWED_ISSUERS.has(claims.iss)) {
      throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Nguồn phát hành Google token không hợp lệ');
    }
    if (claims.aud !== clientId) {
      throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Google token không khớp ứng dụng CloudStay');
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof claims.exp === 'number' && claims.exp <= nowSeconds) {
      throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Phiên xác thực Google đã hết hạn');
    }
    if (claims.email_verified !== true) {
      throw new ApiError(403, 'GOOGLE_EMAIL_NOT_VERIFIED', 'Tài khoản Google chưa xác minh địa chỉ email');
    }
    if (typeof claims.sub !== 'string' || !claims.sub.trim() || typeof claims.email !== 'string' || !claims.email.trim()) {
      throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Thông tin Google thiếu danh tính hợp lệ');
    }

    const email = claims.email.trim().toLowerCase();
    const fullName =
      typeof claims.name === 'string' && claims.name.trim().length >= 2
        ? claims.name.trim().slice(0, 100)
        : email.split('@')[0].slice(0, 100);

    return {
      sub: claims.sub.trim(),
      email,
      emailVerified: true,
      fullName,
      avatarUrl: safeHttpsPicture(claims.picture),
    };
  }

  return {
    enabled: true,
    mode: clientSecret ? 'redirect' : 'id_token',
    clientId,
    buildAuthorizationUrl({ redirectTo = '/', mode = 'login', clientNonce = null } = {}) {
      if (!clientSecret) {
        throw new ApiError(
          503,
          'GOOGLE_OAUTH_NOT_CONFIGURED',
          'Thiếu GOOGLE_CLIENT_SECRET để sử dụng Google OAuth redirect flow trên máy chủ.',
        );
      }
      const state = createState({ redirectTo, mode, clientNonce });
      const url = client.generateAuthUrl({
        access_type: 'online',
        scope: ['openid', 'email', 'profile'],
        prompt: 'select_account',
        state,
        redirect_uri: redirectUri,
      });
      return { url, state };
    },
    async exchangeCode({ code, state, clientNonce = null }) {
      if (!clientSecret) {
        throw new ApiError(
          503,
          'GOOGLE_OAUTH_NOT_CONFIGURED',
          'Google OAuth redirect chưa được cấu hình đầy đủ trên máy chủ.',
        );
      }
      const stateMeta = verifyState(state, clientNonce);
      let tokens;
      try {
        const result = await client.getToken({ code: String(code).trim(), redirect_uri: redirectUri });
        tokens = result?.tokens ?? result;
      } catch {
        throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Không thể đổi mã xác thực Google hoặc mã đã hết hạn');
      }
      if (!tokens?.id_token) {
        throw new ApiError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Google không trả về ID token hợp lệ');
      }
      const identity = await verifyIdToken(tokens.id_token);
      return {
        identity,
        redirectTo: stateMeta.redirectTo,
        mode: stateMeta.mode,
      };
    },
    verifyIdToken,
  };
}
