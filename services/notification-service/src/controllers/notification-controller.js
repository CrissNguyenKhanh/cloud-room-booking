import { z } from "zod";

const eventSchema = z
  .object({
    event_id: z.uuid(),
    event_type: z.enum(["BOOKING_CREATED", "BOOKING_CANCELLED", "STAY_CHECKED_OUT"]),
    aggregate_id: z.uuid(),
    user_id: z.uuid(),
    payload: z.record(z.string(), z.unknown()),
    occurred_at: z.string().optional(),
  })
  .strict();

const listQuerySchema = z.object({
  status: z.string().trim().toLowerCase().pipe(z.enum(["all", "read", "unread"])).default("all"),
  type: z.string().trim().toUpperCase().min(1).max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const uuid = z.uuid();

export const createNotificationController = (service) => ({
  receive: async (req, res) => {
    const result = await service.receive(eventSchema.parse(req.body));
    res.status(result.created ? 201 : 200).json({ data: result.notification });
  },
  list: async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    res.json(await service.list(req.user, query));
  },
  unreadCount: async (req, res) => {
    res.json({ data: await service.unreadCount(req.user) });
  },
  markRead: async (req, res) =>
    res.json({
      data: await service.markRead(uuid.parse(req.params.id), req.user),
    }),
  markAllRead: async (req, res) => {
    res.json({ data: await service.markAllRead(req.user) });
  },
});
