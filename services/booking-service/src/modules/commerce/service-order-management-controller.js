import { z } from 'zod';
import { orderStatuses } from './service-order-management-service.js';
import { requireServiceOrderActor } from './service-order-controller.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const keySchema = z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/);
const list = z.strictObject({
  status: z.enum(orderStatuses).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});
const staffList = list.extend({
  q: z.string().trim().min(1).max(120).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional()
}).refine(({ from, to }) => !from || !to || from <= to, { path: ['to'], message: 'Khoảng thời gian không hợp lệ' });
const action = z.discriminatedUnion('status', [
  z.strictObject({ status: z.enum(['CONFIRMED', 'IN_PROGRESS', 'COMPLETED']), expected_version: z.number().int().min(0) }),
  z.strictObject({ status: z.literal('CANCELLED'), expected_version: z.number().int().min(0),
    reason: z.string().trim().min(3).max(300) })
]);

export function createServiceOrderManagementController(service) {
  return {
    ownList: async (req, res) => res.set('Cache-Control', 'no-store').json(
      await service.listOwn(requireServiceOrderActor(req), list.parse(req.query))
    ),
    staffList: async (req, res) => {
      requireServiceOrderActor(req);
      return res.set('Cache-Control', 'no-store').json(await service.listStaff(staffList.parse(req.query)));
    },
    detail: async (req, res) => {
      requireServiceOrderActor(req);
      return res.set('Cache-Control', 'no-store').json({ data: await service.detail(uuid.parse(req.params.id)) });
    },
    transition: async (req, res) => {
      const { event, replayed } = await service.transition(uuid.parse(req.params.id), requireServiceOrderActor(req),
        keySchema.parse(req.get('Idempotency-Key')), action.parse(req.body));
      if (replayed) res.set('Idempotency-Replayed', 'true');
      res.set('Cache-Control', 'no-store').status(replayed ? 200 : 201).json({ data: event });
    }
  };
}
