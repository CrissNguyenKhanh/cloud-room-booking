import { z } from 'zod';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_CHANNELS,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
} from '../services/support-service.js';

const uuid = z.uuid();

const createTicketSchema = z.object({
  category: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_CATEGORIES)).default('OTHER'),
  priority: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_PRIORITIES)).optional(),
  channel: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_CHANNELS)).optional(),
  booking_code: z.string().trim().max(40).nullable().optional(),
  subject: z.string().trim().max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  initial_message: z.string().trim().min(1).max(2000).optional(),
  client_message_id: z.string().trim().min(1).max(128).optional(),
}).strict().superRefine((val, ctx) => {
  if (val.channel === 'LIVE_CHAT') {
    const hasMsg = Boolean(val.initial_message?.trim() || val.description?.trim());
    if (!hasMsg) {
      ctx.addIssue({
        code: 'custom',
        path: ['initial_message'],
        message: 'Vui lòng nhập nội dung tin nhắn mở đầu cho cuộc trò chuyện',
      });
    }
    return;
  }
  if (!val.subject || val.subject.trim().length < 5) {
    ctx.addIssue({
      code: 'custom',
      path: ['subject'],
      message: 'Tiêu đề cần ít nhất 5 ký tự',
    });
  }
  if (!val.description || val.description.trim().length < 10) {
    ctx.addIssue({
      code: 'custom',
      path: ['description'],
      message: 'Mô tả cần ít nhất 10 ký tự',
    });
  }
});

const listTicketsQuerySchema = z.object({
  status: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_STATUSES)).optional(),
  category: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_CATEGORIES)).optional(),
  priority: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_PRIORITIES)).optional(),
  channel: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_CHANNELS)).optional(),
  unread_only: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
  assigned: z.string().trim().max(64).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const claimSchema = z.object({
  assignee_id: uuid.optional(),
  note: z.string().trim().max(300).optional(),
}).strict().optional();

const messageSchema = z.object({
  body: z.string().trim().min(1, 'Nội dung phản hồi không được để trống').max(2000),
  client_message_id: z.string().trim().min(1).max(128).optional(),
}).strict();

const syncMessagesQuerySchema = z.object({
  after: z.iso.datetime({ offset: true }).optional(),
});

const updateStatusSchema = z.object({
  status: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_STATUSES)).optional(),
  category: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_CATEGORIES)).optional(),
  priority: z.string().trim().toUpperCase().pipe(z.enum(SUPPORT_PRIORITIES)).optional(),
  resolution_note: z.string().trim().max(500).nullable().optional(),
  note: z.string().trim().max(300).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Cần cung cấp thông tin để cập nhật yêu cầu hỗ trợ',
});

export function createSupportController(supportService) {
  return {
    create: async (req, res) => {
      const ticket = await supportService.createTicket(
        req.user.id,
        createTicketSchema.parse(req.body),
        { requestId: req.requestId },
      );
      res.status(201).json({ data: ticket });
    },
    listMine: async (req, res) => {
      const filters = listTicketsQuerySchema.parse(req.query);
      res.json(await supportService.listMyTickets(req.user.id, filters));
    },
    listStaff: async (req, res) => {
      const filters = listTicketsQuerySchema.parse(req.query);
      res.json(await supportService.listStaffTickets(req.user, filters));
    },
    unreadSummary: async (req, res) => {
      res.json({ data: await supportService.getUnreadSummary(req.user) });
    },
    getDetail: async (req, res) => {
      const ticket = await supportService.getTicketDetail(uuid.parse(req.params.id), req.user);
      res.json({ data: ticket });
    },
    listMessages: async (req, res) => {
      const { after } = syncMessagesQuerySchema.parse(req.query);
      const messages = await supportService.listMessagesAfter(uuid.parse(req.params.id), req.user, { after: after ?? null });
      res.json({ data: messages });
    },
    markRead: async (req, res) => {
      res.json({ data: await supportService.markTicketRead(uuid.parse(req.params.id), req.user) });
    },
    claim: async (req, res) => {
      const payload = claimSchema.parse(req.body ?? {}) ?? {};
      const ticket = await supportService.claimTicket(
        uuid.parse(req.params.id),
        req.user,
        payload,
        { requestId: req.requestId },
      );
      res.json({ data: ticket });
    },
    reply: async (req, res) => {
      const result = await supportService.replyTicket(
        uuid.parse(req.params.id),
        req.user,
        messageSchema.parse(req.body),
        { requestId: req.requestId },
      );
      res.status(result.deduplicated ? 200 : 201).json({ data: result });
    },
    updateStatus: async (req, res) => {
      const ticket = await supportService.updateTicketStatus(
        uuid.parse(req.params.id),
        req.user,
        updateStatusSchema.parse(req.body),
        { requestId: req.requestId },
      );
      res.json({ data: ticket });
    },
    close: async (req, res) => {
      const payload = claimSchema.parse(req.body ?? {}) ?? {};
      const ticket = await supportService.closeTicket(
        uuid.parse(req.params.id),
        req.user,
        { note: payload.note },
        { requestId: req.requestId },
      );
      res.json({ data: ticket });
    },
  };
}
