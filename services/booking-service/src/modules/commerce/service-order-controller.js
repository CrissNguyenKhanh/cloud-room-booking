import { z } from 'zod';
import { ApiError } from '../../utils/errors.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const keySchema = z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/);
const createSchema = z.strictObject({
  booking_id: uuid,
  service_id: uuid,
  quantity: z.number().int().min(1).max(10)
});

// This checkout predates Platform's requirePermission helper. Mirror the
// existing services.order_own grants only at this Commerce boundary.
const orderingRoles = new Set(['CUSTOMER', 'USER', 'ADMIN']);
const managementRoles = new Set(['RECEPTIONIST', 'MANAGER', 'ADMIN']);
function requireCommerceRole(roles) {
  return (req, _res, next) => {
    const subject = uuid.safeParse(req.user?.id);
    if (!subject.success) return next(new ApiError(401, 'INVALID_TOKEN', 'JWT không có user ID hợp lệ'));
    const role = typeof req.user.role === 'string' ? req.user.role.trim().toUpperCase() : null;
    if (!roles.has(role)) return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác với đơn dịch vụ'));
    req.serviceOrderUserId = subject.data;
    return next();
  };
}

export const requireOwnServiceOrdering = requireCommerceRole(orderingRoles);
export const requireServiceOrderManagement = requireCommerceRole(managementRoles);

export function createServiceOrderController(service) {
  return {
    create: async (req, res) => {
      const key = keySchema.parse(req.get('Idempotency-Key'));
      const result = await service.create(req.serviceOrderUserId, key, createSchema.parse(req.body));
      if (result.replayed) res.set('Idempotency-Replayed', 'true');
      res.set('Cache-Control', 'no-store').status(result.replayed ? 200 : 201).json({ data: result.order });
    },
    getOwn: async (req, res) => {
      const order = await service.getOwn(req.serviceOrderUserId, uuid.parse(req.params.id));
      res.set('Cache-Control', 'no-store').json({ data: order });
    }
  };
}
