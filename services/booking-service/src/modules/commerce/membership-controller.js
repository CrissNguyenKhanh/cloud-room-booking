import { z } from 'zod';
import { ApiError } from '../../utils/errors.js';

const uuid = z.uuid();
const status = z.enum(['ACTIVE', 'INACTIVE']);
const enrollmentBody = z.strictObject({});
const patchBody = z.strictObject({
  status, expected_version: z.number().int().min(0).max(2_147_483_647),
});
const listQuery = z.strictObject({
  q: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,35}$/).optional(),
  status: status.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const loyaltyQuery = z.strictObject({
  include_tier: z.literal('true').optional(),
  page: z.coerce.number().int().min(1).max(2_147_483_647).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const roleOf = (role) => typeof role === 'string' ? role.trim().toUpperCase() : '';
const customer = (role) => ['USER', 'CUSTOMER'].includes(roleOf(role));
const knownRoles = new Set(['USER','CUSTOMER','MANAGER','ADMIN','RECEPTIONIST','HOUSEKEEPING','SUPPORT']);
const missing = () => new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Không tìm thấy hồ sơ thành viên');
const forbidden = () => new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập hồ sơ thành viên');

function authorize(req, allowed) {
  const subject = uuid.safeParse(req.user?.id);
  const role = roleOf(req.user?.role);
  if (!subject.success || !knownRoles.has(role)) throw new ApiError(401, 'INVALID_TOKEN', 'JWT không hợp lệ');
  if (!allowed(role)) throw forbidden();
  return subject.data.toLowerCase();
}

async function membershipQuery(operation) {
  try { return await operation; }
  catch (cause) {
    const error = new ApiError(500, 'INTERNAL_ERROR', 'Không thể truy cập hồ sơ thành viên');
    error.cause = cause;
    throw error;
  }
}

export function createMembershipController(repository, identityClient, loyaltyRepository) {
  async function verifyCustomer(userId, requestId, verifiedIdentity) {
    const profile = verifiedIdentity ?? await identityClient.assertActive(userId, requestId).catch((cause) => {
      if (cause instanceof ApiError && ['ACCOUNT_LOCKED','ACCOUNT_NOT_AVAILABLE'].includes(cause.code)) throw cause;
      throw new ApiError(503, 'IDENTITY_CHECK_FAILED', 'Chưa thể xác minh tài khoản');
    });
    const identityId = uuid.safeParse(profile?.id);
    if (!identityId.success || identityId.data.toLowerCase() !== userId) {
      throw new ApiError(503, 'IDENTITY_CHECK_FAILED', 'Chưa thể xác minh tài khoản');
    }
    if (profile.status !== 'ACTIVE' || !customer(profile.role)) throw forbidden();
  }

  const canReadOwn = (role) => customer(role) || role === 'ADMIN';
  const canManage = (role) => role === 'MANAGER' || role === 'ADMIN';
  return {
    own: async (req, res) => {
      const userId = authorize(req, canReadOwn);
      res.json({ data: await membershipQuery(repository.findOwn(userId)) });
    },
    enroll: async (req, res) => {
      const userId = authorize(req, customer);
      enrollmentBody.parse(req.body === undefined ? {} : req.body);
      await verifyCustomer(userId, req.requestId, req.verifiedIdentity);
      const { membership, created } = await membershipQuery(repository.enroll(userId));
      res.status(created ? 201 : 200).json({ data: membership });
    },
    updateStatus: async (req, res) => {
      const userId = authorize(req, customer);
      const patch = patchBody.parse(req.body);
      await verifyCustomer(userId, req.requestId, req.verifiedIdentity);
      const result = await membershipQuery(repository.updateStatus(userId, patch.status, patch.expected_version));
      if (!result) {
        if (!await membershipQuery(repository.findOwn(userId))) throw missing();
        throw new ApiError(409, 'MEMBERSHIP_STATUS_CONFLICT', 'Trạng thái hoặc phiên bản đã thay đổi. Hãy tải lại hồ sơ.');
      }
      res.json({ data: result });
    },
    ownLoyalty: async (req, res) => {
      const userId = authorize(req, canReadOwn);
      const query = loyaltyQuery.parse(req.query);
      res.json({ data: await membershipQuery(loyaltyRepository.summary({ userId }, query)) });
    },
    staffLoyalty: async (req, res) => {
      authorize(req, canManage);
      const membershipId = uuid.parse(req.params.id);
      const query = loyaltyQuery.parse(req.query);
      const data = await membershipQuery(loyaltyRepository.summary({ membershipId }, query));
      if (!data) throw missing();
      res.json({ data });
    },
    list: async (req, res) => {
      authorize(req, canManage);
      const query = listQuery.parse(req.query);
      res.json(await membershipQuery(repository.list(query)));
    },
    detail: async (req, res) => {
      authorize(req, canManage);
      const membership = await membershipQuery(repository.findById(uuid.parse(req.params.id)));
      if (!membership) throw missing();
      res.json({ data: membership });
    },
  };
}
