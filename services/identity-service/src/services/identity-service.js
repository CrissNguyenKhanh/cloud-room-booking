import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors.js';
import { normalizeRole, ROLES, STAFF_ROLES } from '../config/rbac.js';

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

export class IdentityService {
  constructor(repository, config, notificationClient = createNotificationSummaryClient(config)) {
    this.repository = repository;
    this.config = config;
    this.notificationClient = notificationClient;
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
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng');
    }
    if (user.status !== 'ACTIVE') {
      throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');
    }

    const role = normalizeRole(user.role) ?? ROLES.CUSTOMER;
    const sessionVersion = Number(user.session_version ?? 1);
    const token = jwt.sign(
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

  async getMyProfile(userId) {
    const user = await this.repository.findPublicById(userId);
    if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    return user;
  }

  async updateMyProfile(userId, patch) {
    const updated = await this.repository.updateProfile(userId, patch);
    if (!updated) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    return updated;
  }

  async changeMyPassword(userId, { current_password: currentPassword, new_password: newPassword }, context) {
    const account = await this.repository.findCredentialsById(userId);
    if (!account) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    if (account.status !== 'ACTIVE') throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa');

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
