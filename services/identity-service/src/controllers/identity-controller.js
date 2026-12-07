import { z } from 'zod';
import { ApiError } from '../utils/errors.js';
import { ACCOUNT_ROLES, normalizeRole, STAFF_ROLES } from '../config/rbac.js';

const uuid = z.uuid();
const emailField = z.string().trim().pipe(z.email());

const phoneField = z
  .string()
  .trim()
  .regex(/^[0-9+\-\s()]{8,20}$/, 'Số điện thoại không hợp lệ');

const avatarUrlField = z
  .string()
  .trim()
  .max(500)
  .url('Avatar URL không hợp lệ')
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Avatar URL phải sử dụng giao thức http hoặc https');

const registerSchema = z.object({
  email: emailField,
  password: z.string().min(8).max(72),
  full_name: z.string().trim().min(2).max(100),
}).strict();

const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1).max(72),
}).strict();

const updateProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(100).optional(),
  phone: phoneField.nullable().optional(),
  avatar_url: avatarUrlField.nullable().optional(),
  preferred_language: z.enum(['vi', 'en']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Cần cung cấp ít nhất một trường để cập nhật',
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(72),
  new_password: z.string().min(8).max(72),
}).strict().refine((value) => value.new_password !== value.current_password, {
  path: ['new_password'],
  message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
});

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'LOCKED']),
}).strict();

const roleSchema = z.object({
  role: z.enum(ACCOUNT_ROLES),
}).strict();

const createStaffSchema = z.object({
  email: emailField,
  password: z.string().min(8).max(72),
  full_name: z.string().trim().min(2).max(100),
  role: z.enum(STAFF_ROLES),
  phone: phoneField.nullable().optional(),
  preferred_language: z.enum(['vi', 'en']).default('vi'),
}).strict();

const updateStaffSchema = z.object({
  full_name: z.string().trim().min(2).max(100).optional(),
  phone: phoneField.nullable().optional(),
  preferred_language: z.enum(['vi', 'en']).optional(),
  role: z.enum(STAFF_ROLES).optional(),
  status: z.enum(['ACTIVE', 'LOCKED']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Cần cung cấp ít nhất một trường để cập nhật',
});

const listUsersQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  role: z.string().trim().toUpperCase().transform((value, ctx) => {
    const normalized = normalizeRole(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Vai trò lọc không hợp lệ' });
      return z.NEVER;
    }
    return normalized;
  }).optional(),
  status: z.string().trim().toUpperCase().pipe(z.enum(['ACTIVE', 'LOCKED'])).optional(),
  sort: z.enum(['created_at_desc', 'created_at_asc', 'full_name_asc', 'email_asc']).default('created_at_desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const auditQuerySchema = z.object({
  action: z.string().trim().toUpperCase().min(1).max(60).optional(),
  actor_id: uuid.optional(),
  target_type: z.string().trim().min(1).max(40).optional(),
  target_id: z.string().trim().min(1).max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const dashboardQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(30),
});

const timeZoneSchema = z.string().trim().min(2).max(60).refine((value) => {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'Múi giờ IANA không hợp lệ');

const updateSettingsSchema = z.object({
  system_name: z.string().trim().min(1).max(100).optional(),
  hotel_name: z.string().trim().min(1).max(120).optional(),
  contact_hotline: z.string().trim().min(6).max(30).optional(),
  contact_email: z.email().max(120).optional(),
  hotel_address: z.string().trim().min(2).max(250).optional(),
  default_language: z.enum(['vi', 'en']).optional(),
  timezone: timeZoneSchema.optional(),
  default_check_in_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Định dạng HH:MM').optional(),
  default_check_out_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Định dạng HH:MM').optional(),
  support_hours: z.string().trim().min(1).max(100).optional(),
  public_policies: z.object({
    cancellation_notice_hours: z.number().int().min(0).max(720).optional(),
    currency: z.enum(['VND', 'USD']).optional(),
    check_in_note: z.string().trim().max(300).optional(),
  }).strict().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Cần cung cấp ít nhất một cấu hình để cập nhật',
});

export function createIdentityController(service, repository) {
  return {
    register: async (req, res) => {
      res.status(201).json({ data: await service.register(registerSchema.parse(req.body)) });
    },
    login: async (req, res) => {
      res.json({ data: await service.login(loginSchema.parse(req.body)) });
    },
    me: async (req, res) => {
      res.json({ data: await service.getMyProfile(req.user.id) });
    },
    updateMe: async (req, res) => {
      res.json({ data: await service.updateMyProfile(req.user.id, updateProfileSchema.parse(req.body)) });
    },
    changeMyPassword: async (req, res) => {
      res.json({
        data: await service.changeMyPassword(
          req.user.id,
          changePasswordSchema.parse(req.body),
          { requestId: req.requestId },
        ),
      });
    },
    list: async (req, res) => {
      const filters = listUsersQuerySchema.parse(req.query);
      res.json(await service.listUsers(filters));
    },
    getUser: async (req, res) => {
      res.json({ data: await service.getUserById(uuid.parse(req.params.id)) });
    },
    updateStatus: async (req, res) => {
      const user = await service.updateUserStatus(
        uuid.parse(req.params.id),
        statusSchema.parse(req.body).status,
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.json({ data: user });
    },
    updateRole: async (req, res) => {
      const user = await service.updateUserRole(
        uuid.parse(req.params.id),
        roleSchema.parse(req.body).role,
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.json({ data: user });
    },
    createStaff: async (req, res) => {
      const staff = await service.createStaff(
        createStaffSchema.parse(req.body),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.status(201).json({ data: staff });
    },
    updateStaff: async (req, res) => {
      const staff = await service.updateStaff(
        uuid.parse(req.params.id),
        updateStaffSchema.parse(req.body),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.json({ data: staff });
    },
    listAuditLogs: async (req, res) => {
      res.json(await service.listAuditLogs(auditQuerySchema.parse(req.query)));
    },
    dashboard: async (req, res) => {
      res.json({
        data: await service.getDashboard(dashboardQuerySchema.parse(req.query), {
          authorizationHeader: req.get('Authorization'),
          requestId: req.requestId,
        }),
      });
    },
    publicSettings: async (_req, res) => {
      res.json({ data: await service.getPublicSettings() });
    },
    listAdminSettings: async (_req, res) => {
      res.json({ data: await service.listAdminSettings() });
    },
    updateAdminSettings: async (req, res) => {
      res.json({
        data: await service.updateAdminSettings(
          updateSettingsSchema.parse(req.body),
          { actorId: req.user.id, requestId: req.requestId },
        ),
      });
    },
    internalStatus: async (req, res) => {
      const id = uuid.parse(req.params.id);
      const user = repository.findAuthStateById
        ? await repository.findAuthStateById(id)
        : await repository.findPublicById(id);
      if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
      res.json({
        data: {
          id: user.id,
          role: normalizeRole(user.role) ?? user.role,
          status: user.status,
          session_version: Number(user.session_version ?? 1),
        },
      });
    },
  };
}
