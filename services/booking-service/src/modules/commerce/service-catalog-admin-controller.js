import { z } from 'zod';
import { ApiError } from '../../utils/errors.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const status = z.enum(['AVAILABLE', 'UNAVAILABLE']);
const boundedText = (n) => z.string().trim().min(1).refine((value) =>
  [...value].length <= n && !value.includes('\u0000'), { message: `Văn bản phải từ 1 đến ${n} ký tự hợp lệ` });
const create = z.strictObject({
  name: boundedText(120), description: boundedText(1000),
  image_url: z.string().max(2048).nullable().optional(), price_amount: z.number().int().min(0).max(2147483647),
  currency: z.literal('VND'), availability_status: status.optional()
});
const edit = create.partial().extend({ expected_version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) })
  .refine((data) => Object.keys(data).some((key) => key !== 'expected_version' && key !== 'currency'),
    { message: 'Hãy chọn ít nhất một trường cần cập nhật' });
const query = z.strictObject({
  q: z.string().trim().min(1).max(120).refine((value) => !value.includes('\u0000')).optional(),
  status: status.optional(), page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});

// Catalog authority is narrower than the 004 order management permission.
export function requireServiceCatalogAdmin(req, _res, next) {
  const actor = uuid.safeParse(req.user?.id);
  if (!actor.success) return next(new ApiError(401, 'INVALID_TOKEN', 'JWT không có user ID hợp lệ'));
  const role = typeof req.user.role === 'string' ? req.user.role.trim().toUpperCase() : '';
  if (!['MANAGER', 'ADMIN'].includes(role)) return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền quản trị danh mục dịch vụ'));
  req.serviceCatalogActor = actor.data;
  return next();
}

export function createServiceCatalogAdminController(service) {
  return {
    list: async (req, res) => res.set('Cache-Control', 'no-store').json(await service.list(query.parse(req.query))),
    create: async (req, res) => res.set('Cache-Control', 'no-store').status(201)
      .json({ data: await service.create(create.parse(req.body), req.serviceCatalogActor) }),
    update: async (req, res) => res.set('Cache-Control', 'no-store')
      .json({ data: await service.update(uuid.parse(req.params.id), edit.parse(req.body), req.serviceCatalogActor) })
  };
}
