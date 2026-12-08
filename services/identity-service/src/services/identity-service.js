import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { normalizeRole, ROLES, STAFF_ROLES } from '../config/rbac.js';
import { detectAvatarImage, isAllowedDeclaredAvatarMime } from '../utils/avatar-image.js';

export function createNotificationSummaryClient(config) {
  if (!config?.notificationServiceUrl) return null;

  return {
    async getUnreadCount(authorizationHeader, requestId) {
      if (!authorizationHeader) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.notificationTimeoutMs ?? 1500);
      try {
        const response = await fetch(`${config.notificationServiceUrl}/api/v1/notifications/unread-count`, {
          headers: {
            Authorization: authorizationHeader,
            'X-Request-Id': requestId,
          },
          signal: controller.signal,
        });
        if (!response.ok) return null;
        const body = await response.json();
        const count = body?.data?.unread_count;
        return typeof count === 'number' ? count : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

function mapRepositoryOutcomeError(outcome) {
  switch (outcome) {
    case 'NOT_FOUND':
      return new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    case 'SELF_LOCK_FORBIDDEN':
      return new ApiError(409, 'SELF_LOCK_FORBIDDEN', 'Không thể tự khóa tài khoản đang sử dụng');
    case 'SELF_ROLE_CHANGE_FORBIDDEN':
      return new ApiError(409, 'SELF_ROLE_CHANGE_FORBIDDEN', 'Không thể tự thay đổi vai trò quản trị của chính mình');
    case 'LAST_ADMIN_PROTECTED':
      return new ApiError(409, 'LAST_ADMIN_PROTECTED', 'Không thể khóa hoặc hạ quyền quản trị viên hoạt động cuối cùng');
    case 'EMAIL_EXISTS':
      return new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng');
    case 'ADMIN_PROTECTED':
      return new ApiError(409, 'ADMIN_PROTECTED', 'Không thể chỉnh sửa tài khoản quản trị hệ thống qua API nhân viên');
    case 'NOT_STAFF':
      return new ApiError(409, 'NOT_STAFF_ACCOUNT', 'Tài khoản này không thuộc nhóm nhân viên');
    default:
      return new ApiError(500, 'INTERNAL_ERROR', 'Không thể hoàn tất thao tác');
  }
}

function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export class IdentityService {
  constructor(
    repository,
    config,
    notificationClient = createNotificationSummaryClient(config),
    { mailAdapter = null, avatarStorage = null, googleOAuth = null } = {},
  ) {
    this.repository = repository;
    this.config = config;
    this.notificationClient = notificationClient;
    this.mailAdapter = mailAdapter;
    this.avatarStorage = avatarStorage;
    this.googleOAuth = googleOAuth;
  }

  _signAccessToken(user) {
    const role = normalizeRole(user.role) ?? ROLES.CUSTOMER;
    const sessionVersion = Number(user.session_version ?? 1);
    return jwt.sign(
      { role, status: user.status, sv: sessionVersion },
      this.config.jwtSecret,
      {
        algorithm: 'HS256',
        subject: user.id,
        issuer: this.config.jwtIssuer,
        audience: this.config.jwtAudience,
        expiresIn: this.config.jwtExpiresIn,
      },
    );
  }

  async register({ email, password, full_name }) {
    const normalizedEmail = email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await this.repository.create({
      email: normalizedEmail,
      passwordHash,
      fullName: full_name.trim(),
      role: ROLES.CUSTOMER,
    });
    if (!user) throw new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng');
    return user;
  }

  async login({ email, password }) {
    const user = await this.repository.findByEmail(email.trim().toLowerCase());
    if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng');
    }
    if (user.status !== 'ACTIVE') {
      throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
    }

    const token = this._signAccessToken(user);

    if (this.repository.touchLastLogin) {
      try {
        await this.repository.touchLastLogin(user.id);
      } catch {
        // Non-critical login timestamp update must not block sign-in.
      }
    }

    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in: this.config.jwtExpiresIn,
    };
  }

  getGoogleOAuthStatus() {
    return {
      enabled: Boolean(this.googleOAuth?.enabled),
      mode: this.googleOAuth?.mode ?? null,
      client_id: this.googleOAuth?.enabled ? this.googleOAuth.clientId : null,
    };
  }

  getGoogleAuthorizationUrl({ redirectTo = '/', mode = 'login', clientNonce = null } = {}) {
    if (!this.googleOAuth?.enabled) {
      throw new ApiError(
        503,
        'GOOGLE_OAUTH_NOT_CONFIGURED',
        'Đăng nhập Google chưa được cấu hình (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
      );
    }
    return this.googleOAuth.buildAuthorizationUrl({ redirectTo, mode, clientNonce });
  }

  async _issueGoogleSession(identity, { requestId = null, redirectTo = '/' } = {}) {
    if (!this.repository.authenticateGoogleIdentity) {
      throw new ApiError(500, 'INTERNAL_ERROR', 'Google identity repository is unavailable');
    }
    const result = await this.repository.authenticateGoogleIdentity({
      sub: identity.sub,
      email: identity.email,
      emailVerified: identity.emailVerified,
      fullName: identity.fullName,
      avatarUrl: identity.avatarUrl,
      requestId,
    });

    if (result.outcome === 'EMAIL_NOT_VERIFIED') {
      throw new ApiError(403, 'GOOGLE_EMAIL_NOT_VERIFIED', 'Tài khoản Google chưa xác minh email');
    }
    if (result.outcome === 'ACCOUNT_LOCKED') {
      throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
    }
    if (result.outcome === 'OAUTH_STAFF_LINK_FORBIDDEN') {
      throw new ApiError(
        403,
        'OAUTH_STAFF_LINK_FORBIDDEN',
        'Tài khoản nhân sự hoặc quản trị không tự động liên kết với Google. Vui lòng đăng nhập bằng mật khẩu.',
      );
    }
    if (result.outcome === 'OAUTH_ACCOUNT_CONFLICT') {
      throw new ApiError(
        409,
        'OAUTH_ACCOUNT_CONFLICT',
        'Email này đã liên kết với một tài khoản Google khác.',
      );
    }
    if (result.outcome !== 'OK' || !result.user) {
      throw new ApiError(500, 'INTERNAL_ERROR', 'Không thể hoàn tất đăng nhập Google');
    }

    const token = this._signAccessToken(result.user);
    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in: this.config.jwtExpiresIn,
      is_new_user: Boolean(result.isNewUser),
      redirect_to: redirectTo,
    };
  }

  async loginWithGoogleCallback({ code, state, clientNonce = null }, context = {}) {
    if (!this.googleOAuth?.enabled) {
      throw new ApiError(
        503,
        'GOOGLE_OAUTH_NOT_CONFIGURED',
        'Đăng nhập Google chưa được cấu hình (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
      );
    }
    const { identity, redirectTo } = await this.googleOAuth.exchangeCode({ code, state, clientNonce });
    return this._issueGoogleSession(identity, {
      requestId: context.requestId ?? null,
      redirectTo,
    });
  }

  async loginWithGoogleCredential({ credential, redirectTo = '/' }, context = {}) {
    if (!this.googleOAuth?.enabled) {
      throw new ApiError(
        503,
        'GOOGLE_OAUTH_NOT_CONFIGURED',
        'Đăng nhập Google chưa được cấu hình (thiếu GOOGLE_CLIENT_ID).',
      );
    }
    const identity = await this.googleOAuth.verifyIdToken(credential);
    return this._issueGoogleSession(identity, {
      requestId: context.requestId ?? null,
      redirectTo,
    });
  }

  async getMyProfile(userId) {
    const user = await this.repository.findPublicById(userId);
    if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    return user;
  }

  async updateMyProfile(userId, patch) {
    let previousAvatarPublicId = null;
    if (Object.prototype.hasOwnProperty.call(patch, 'avatar_url') && this.repository.findCredentialsById) {
      const existing = await this.repository.findCredentialsById(userId);
      previousAvatarPublicId = existing?.avatar_public_id ?? null;
    }

    const updated = await this.repository.updateProfile(userId, patch);
    if (!updated) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');

    if (previousAvatarPublicId && this.avatarStorage?.enabled) {
      await this.avatarStorage.destroyAvatar?.(previousAvatarPublicId).catch(() => {});
    }
    return updated;
  }

  async changeMyPassword(userId, { current_password: currentPassword, new_password: newPassword }, context) {
    const account = await this.repository.findCredentialsById(userId);
    if (!account) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    if (account.status !== 'ACTIVE') throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
    if (!account.password_hash) {
      throw new ApiError(
        400,
        'PASSWORD_LOGIN_NOT_ENABLED',
        'Tài khoản đăng nhập qua Google chưa thiết lập mật khẩu cục bộ. Vui lòng dùng chức năng Quên mật khẩu để tạo mật khẩu.',
      );
    }

    const matches = await bcrypt.compare(currentPassword, account.password_hash);
    if (!matches) {
      throw new ApiError(401, 'INVALID_CURRENT_PASSWORD', 'Mật khẩu hiện tại không đúng');
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    const updated = await this.repository.updatePassword(userId, newHash, {
      actorId: userId,
      requestId: context?.requestId ?? null,
    });
    if (!updated) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');

    return {
      updated: true,
      reauthentication_required: true,
    };
  }

  async requestPasswordReset({ email }, context = {}) {
    if (!this.mailAdapter?.enabled) {
      throw new ApiError(
        503,
        'EMAIL_SERVICE_NOT_CONFIGURED',
        'Dịch vụ gửi email đặt lại mật khẩu chưa được cấu hình trên môi trường này. Vui lòng liên hệ quản trị viên để được hỗ trợ.',
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const genericResponse = {
      accepted: true,
      message: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi.',
    };

    const user = await this.repository.findByEmail(normalizedEmail);
    if (!user || user.status !== 'ACTIVE' || !this.repository.createPasswordResetToken) {
      return genericResponse;
    }

    const ttlMinutes = Number(this.config?.passwordResetTtlMinutes ?? 15);
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    await this.repository.createPasswordResetToken(user.id, {
      tokenHash,
      expiresAt,
      requestedIp: context.ip ?? null,
      requestId: context.requestId ?? null,
    });

    const resetUrl = `${this.config.frontendOrigin.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(rawToken)}`;
    await this.mailAdapter.sendPasswordReset({
      to: user.email,
      fullName: user.full_name,
      resetUrl,
      expiresInMinutes: ttlMinutes,
    });

    return genericResponse;
  }

  async resetPassword({ token, new_password: newPassword }, context = {}) {
    if (!this.repository.resetPasswordWithToken) {
      throw new ApiError(500, 'INTERNAL_ERROR', 'Chức năng đặt lại mật khẩu chưa khả dụng');
    }

    const tokenHash = hashResetToken(token.trim());
    const newHash = await bcrypt.hash(newPassword, 12);
    const result = await this.repository.resetPasswordWithToken(tokenHash, newHash, {
      requestId: context.requestId ?? null,
    });

    if (result?.outcome === 'ACCOUNT_LOCKED') {
      throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
    }
    if (!result || result.outcome !== 'OK') {
      throw new ApiError(
        400,
        'INVALID_RESET_TOKEN',
        'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      );
    }

    return {
      reset: true,
      reauthentication_required: true,
    };
  }

  async uploadMyAvatar(userId, file, context = {}) {
    if (!file?.buffer?.length) {
      throw new ApiError(400, 'FILE_REQUIRED', 'Vui lòng chọn tệp ảnh đại diện để tải lên');
    }
    if (!isAllowedDeclaredAvatarMime(file.mimetype)) {
      throw new ApiError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP; không hỗ trợ tệp SVG hoặc tệp thực thi',
      );
    }
    const detected = detectAvatarImage(file.buffer);
    if (!detected) {
      throw new ApiError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP; không hỗ trợ tệp SVG hoặc tệp thực thi',
      );
    }

    const maxBytes = Number(this.config?.avatarMaxBytes ?? 2 * 1024 * 1024);
    if (file.buffer.length > maxBytes) {
      const maxMb = Math.round((maxBytes / 1024 / 1024) * 10) / 10;
      throw new ApiError(413, 'FILE_TOO_LARGE', `Ảnh đại diện tối đa ${maxMb} MB`);
    }

    const account = await this.repository.findCredentialsById(userId);
    if (!account) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    if (account.status !== 'ACTIVE') throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');

    if (!this.avatarStorage?.enabled) {
      throw new ApiError(
        503,
        'STORAGE_NOT_CONFIGURED',
        'Chưa cấu hình dịch vụ lưu trữ ảnh đại diện (Cloudinary) trên môi trường này. Bạn vẫn có thể sử dụng Avatar URL trực tiếp.',
      );
    }

    const uploaded = await this.avatarStorage.uploadAvatar({
      buffer: file.buffer,
      userId,
      mime: detected.mime,
      publicBaseUrl: context.publicBaseUrl ?? null,
    });

    let updateResult;
    try {
      updateResult = await this.repository.updateAvatar(
        userId,
        {
          avatarUrl: uploaded.url,
          avatarPublicId: uploaded.publicId ?? null,
        },
        { actorId: userId, requestId: context.requestId ?? null },
      );
    } catch (error) {
      await this.avatarStorage.destroyAvatar?.(uploaded.publicId).catch(() => {});
      throw error;
    }

    if (!updateResult?.user) {
      await this.avatarStorage.destroyAvatar?.(uploaded.publicId).catch(() => {});
      throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    }

    if (
      updateResult.previousAvatarPublicId &&
      updateResult.previousAvatarPublicId !== uploaded.publicId
    ) {
      await this.avatarStorage.destroyAvatar?.(updateResult.previousAvatarPublicId).catch(() => {});
    }

    return updateResult.user;
  }

  async removeMyAvatar(userId, context = {}) {
    const account = await this.repository.findCredentialsById(userId);
    if (!account) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');

    let updatedUser = null;
    if (this.repository.updateAvatar) {
      const result = await this.repository.updateAvatar(
        userId,
        { avatarUrl: null, avatarPublicId: null },
        { actorId: userId, requestId: context.requestId ?? null },
      );
      updatedUser = result?.user ?? null;
      if (result?.previousAvatarPublicId && this.avatarStorage?.enabled) {
        await this.avatarStorage.destroyAvatar?.(result.previousAvatarPublicId).catch(() => {});
      }
    } else {
      updatedUser = await this.repository.updateProfile(userId, { avatar_url: null });
    }

    if (!updatedUser) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    return updatedUser;
  }

  async listUsers(filters) {
    if (this.repository.listUsers) {
      const { users, total } = await this.repository.listUsers(filters);
      return {
        data: users,
        meta: { page: filters.page, limit: filters.limit, total },
      };
    }
    const users = await this.repository.list();
    return {
      data: users,
      meta: { page: 1, limit: users.length || filters.limit, total: users.length },
    };
  }

  async getUserById(id) {
    const user = await this.repository.findPublicById(id);
    if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    return user;
  }

  async updateUserStatus(id, status, context) {
    const result = await this.repository.updateStatus(id, status, context);
    if (!result) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    if (result.outcome) {
      if (result.outcome !== 'OK') throw mapRepositoryOutcomeError(result.outcome);
      return result.user;
    }
    return result;
  }

  async updateUserRole(id, role, context) {
    const normalized = normalizeRole(role);
    if (!normalized) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Vai trò không hợp lệ');
    }
    const result = await this.repository.updateRole(id, normalized, context);
    if (result.outcome !== 'OK') throw mapRepositoryOutcomeError(result.outcome);
    return result.user;
  }

  async createStaff(payload, context) {
    if (!STAFF_ROLES.includes(payload.role)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Vai trò nhân viên không hợp lệ');
    }
    const normalizedEmail = payload.email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(payload.password, 12);
    const result = await this.repository.createStaff(
      {
        email: normalizedEmail,
        passwordHash,
        fullName: payload.full_name.trim(),
        role: payload.role,
        phone: payload.phone ?? null,
        preferredLanguage: payload.preferred_language ?? 'vi',
      },
      context,
    );
    if (result.outcome !== 'OK') throw mapRepositoryOutcomeError(result.outcome);
    return result.user;
  }

  async updateStaff(id, patch, context) {
    if (patch.role !== undefined && !STAFF_ROLES.includes(patch.role)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Vai trò nhân viên không hợp lệ');
    }
    const result = await this.repository.updateStaff(id, patch, context);
    if (result.outcome !== 'OK') throw mapRepositoryOutcomeError(result.outcome);
    return result.user;
  }

  async listAuditLogs(filters) {
    const { logs, total } = await this.repository.listAuditLogs(filters);
    return {
      data: logs,
      meta: { page: filters.page, limit: filters.limit, total },
    };
  }

  async getDashboard({ days = 30 } = {}, context = {}) {
    const stats = await this.repository.getDashboardStats({ days });
    const unreadCount = this.notificationClient
      ? await this.notificationClient.getUnreadCount(context.authorizationHeader, context.requestId)
      : null;

    return {
      ...stats,
      notifications: {
        unread_count: unreadCount,
        available: unreadCount !== null,
      },
    };
  }

  async getPublicSettings() {
    return this.repository.getPublicSettings();
  }

  async listAdminSettings() {
    return this.repository.listAllSettings();
  }

  async updateAdminSettings(updates, context) {
    return this.repository.updateSettings(updates, context);
  }
}
