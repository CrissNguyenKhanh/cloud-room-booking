import crypto from 'node:crypto';
import { hasPermission, PERMISSIONS, ROLES } from '../config/rbac.js';
import { ApiError } from '../utils/errors.js';

export const SUPPORT_CATEGORIES = Object.freeze([
  'BOOKING',
  'PAYMENT',
  'ACCOUNT',
  'SERVICE',
  'COMPLAINT',
  'OTHER',
]);

export const SUPPORT_PRIORITIES = Object.freeze(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
export const SUPPORT_STATUSES = Object.freeze(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
export const SUPPORT_CHANNELS = Object.freeze(['TICKET', 'LIVE_CHAT']);

const ALLOWED_STATUS_TRANSITIONS = Object.freeze({
  OPEN: new Set(['IN_PROGRESS', 'RESOLVED', 'CLOSED']),
  IN_PROGRESS: new Set(['OPEN', 'RESOLVED', 'CLOSED']),
  RESOLVED: new Set(['IN_PROGRESS', 'CLOSED']),
  CLOSED: new Set(['IN_PROGRESS']),
});

function generateTicketCode() {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SUP-${token}`;
}

function canManageSupport(actor) {
  return Boolean(actor?.role && hasPermission(actor.role, PERMISSIONS.SUPPORT_MANAGE));
}

function assertTicketAccess(ticket, actor) {
  if (!ticket) {
    throw new ApiError(404, 'TICKET_NOT_FOUND', 'Không tìm thấy yêu cầu hỗ trợ');
  }
  if (canManageSupport(actor)) return;
  if (actor?.role === ROLES.CUSTOMER && ticket.customer_id === actor.id) return;
  throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập yêu cầu hỗ trợ này');
}

export class SupportService {
  constructor(
    supportRepository,
    userRepository = null,
    { realtimePublisher = null, messageBurstMax = 12, messageBurstWindowMs = 10_000 } = {},
  ) {
    this.supportRepository = supportRepository;
    this.userRepository = userRepository;
    this.realtimePublisher = realtimePublisher;
    this.messageBurstMax = messageBurstMax;
    this.messageBurstWindowMs = messageBurstWindowMs;
    this.messageRateMap = new Map();
  }

  setRealtimePublisher(publisher) {
    this.realtimePublisher = publisher ?? null;
  }

  _checkMessageSpamLimit(userId, ticketId) {
    if (!this.messageBurstMax || this.messageBurstMax <= 0) return;
    const now = Date.now();
    const key = `${userId}:${ticketId}`;
    const timestamps = (this.messageRateMap.get(key) ?? []).filter((ts) => now - ts < this.messageBurstWindowMs);
    if (timestamps.length >= this.messageBurstMax) {
      throw new ApiError(429, 'RATE_LIMITED', 'Bạn gửi tin nhắn quá nhanh, vui lòng đợi vài giây');
    }
    timestamps.push(now);
    this.messageRateMap.set(key, timestamps);
    if (this.messageRateMap.size > 2000) {
      for (const [k, list] of this.messageRateMap.entries()) {
        if (!list.some((ts) => now - ts < this.messageBurstWindowMs)) {
          this.messageRateMap.delete(k);
        }
      }
    }
  }

  async createTicket(customerId, payload, context = {}) {
    const channel = payload.channel ?? 'TICKET';
    const category = payload.category ?? 'OTHER';
    const priority = payload.priority ?? (category === 'COMPLAINT' ? 'HIGH' : 'NORMAL');
    const bookingCode = payload.booking_code?.trim() || null;
    const initialMessage = payload.initial_message?.trim() || null;
    const fallbackSubject = initialMessage
      ? `Hỗ trợ trực tuyến: ${initialMessage.slice(0, 60)}`
      : `Hỗ trợ trực tuyến (${category})`;
    const resolvedSubject =
      payload.subject?.trim() ||
      (fallbackSubject.length >= 5 ? fallbackSubject : `Hỗ trợ trực tuyến (${category})`);
    const resolvedDescription =
      payload.description?.trim() || initialMessage || resolvedSubject;

    let attempts = 0;
    while (attempts < 3) {
      attempts += 1;
      try {
        const created = await this.supportRepository.createTicket({
          ticketCode: generateTicketCode(),
          customerId,
          category,
          priority,
          bookingCode,
          channel,
          subject: resolvedSubject,
          description: resolvedDescription,
          initialMessage,
          clientMessageId: payload.client_message_id?.trim() || null,
          requestId: context.requestId ?? null,
        });
        this.realtimePublisher?.publishTicketUpdated?.({ ticket: created });
        if (created?.messages?.length > 0) {
          this.realtimePublisher?.publishMessageCreated?.({
            ticket: created,
            message: created.messages[created.messages.length - 1],
          });
        }
        return created;
      } catch (error) {
        if (error?.code === '23505' && attempts < 3) continue;
        throw error;
      }
    }
    throw new ApiError(500, 'INTERNAL_ERROR', 'Không thể khởi tạo mã yêu cầu hỗ trợ');
  }

  async listMyTickets(customerId, filters = {}) {
    const { tickets, total } = await this.supportRepository.listTickets({
      customerId,
      viewerId: customerId,
      channel: filters.channel ?? null,
      status: filters.status ?? null,
      category: filters.category ?? null,
      unreadOnly: Boolean(filters.unread_only),
      q: filters.q ?? null,
      page: filters.page ?? 1,
      limit: filters.limit ?? 20,
    });
    return {
      data: tickets,
      meta: {
        page: filters.page ?? 1,
        limit: filters.limit ?? 20,
        total,
      },
    };
  }

  async listStaffTickets(actor, filters = {}) {
    let assignedTo = null;
    let unassignedOnly = false;
    if (filters.assigned === 'mine') {
      assignedTo = actor.id;
    } else if (filters.assigned === 'unassigned') {
      unassignedOnly = true;
    } else if (filters.assigned) {
      assignedTo = filters.assigned;
    }

    const { tickets, total } = await this.supportRepository.listTickets({
      viewerId: actor.id,
      channel: filters.channel ?? null,
      status: filters.status ?? null,
      category: filters.category ?? null,
      priority: filters.priority ?? null,
      assignedTo,
      unassignedOnly,
      unreadOnly: Boolean(filters.unread_only),
      q: filters.q ?? null,
      page: filters.page ?? 1,
      limit: filters.limit ?? 20,
    });
    return {
      data: tickets,
      meta: {
        page: filters.page ?? 1,
        limit: filters.limit ?? 20,
        total,
      },
    };
  }

  async getTicketDetail(ticketId, actor) {
    const ticket = await this.supportRepository.getTicketDetail(ticketId, actor?.id ?? null);
    assertTicketAccess(ticket, actor);
    return ticket;
  }

  async getUnreadSummary(actor) {
    if (!this.supportRepository.getUnreadSummary) {
      return { unread_messages: 0, unread_tickets: 0 };
    }
    return this.supportRepository.getUnreadSummary({
      customerId: canManageSupport(actor) ? null : actor.id,
      viewerId: actor.id,
    });
  }

  async markTicketRead(ticketId, actor) {
    const existing = await this.supportRepository.getTicketDetail(ticketId, actor?.id ?? null);
    assertTicketAccess(existing, actor);
    if (this.supportRepository.markRead) {
      await this.supportRepository.markRead(ticketId, actor.id);
    }
    return { ticket_id: ticketId, unread_count: 0 };
  }

  async listMessagesAfter(ticketId, actor, { after = null } = {}) {
    const existing = await this.supportRepository.getTicketDetail(ticketId, actor?.id ?? null);
    assertTicketAccess(existing, actor);
    if (!this.supportRepository.listMessagesAfter) {
      return (existing.messages ?? []).filter((m) => !after || new Date(m.created_at) > new Date(after));
    }
    return this.supportRepository.listMessagesAfter(ticketId, { after });
  }

  async claimTicket(ticketId, actor, payload = {}, context = {}) {
    let assigneeId = actor.id;
    if (payload.assignee_id && payload.assignee_id !== actor.id) {
      if (actor.role !== ROLES.ADMIN) {
        throw new ApiError(403, 'FORBIDDEN', 'Chỉ quản trị viên mới có thể phân công cho nhân sự khác');
      }
      if (this.userRepository?.findPublicById) {
        const target = await this.userRepository.findPublicById(payload.assignee_id);
        if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy nhân sự được phân công');
        if (target.status !== 'ACTIVE' || !hasPermission(target.role, PERMISSIONS.SUPPORT_MANAGE)) {
          throw new ApiError(400, 'INVALID_ASSIGNEE', 'Người được phân công phải đang hoạt động và có quyền hỗ trợ');
        }
      }
      assigneeId = payload.assignee_id;
    }

    const result = await this.supportRepository.claimTicket(ticketId, {
      assigneeId,
      actorId: actor.id,
      note: payload.note?.trim() || null,
      requestId: context.requestId ?? null,
    });
    if (result.outcome === 'NOT_FOUND') {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Không tìm thấy yêu cầu hỗ trợ');
    }
    if (result.outcome === 'TICKET_CLOSED') {
      throw new ApiError(409, 'TICKET_CLOSED', 'Yêu cầu đã đóng, không thể tiếp nhận');
    }
    this.realtimePublisher?.publishTicketUpdated?.({ ticket: result.ticket });
    return result.ticket;
  }

  async replyTicket(ticketId, actor, { body, client_message_id: clientMessageId = null }, context = {}) {
    const existing = await this.supportRepository.getTicketDetail(ticketId, actor?.id ?? null);
    assertTicketAccess(existing, actor);

    if (existing.status === 'CLOSED') {
      throw new ApiError(409, 'TICKET_CLOSED', 'Yêu cầu đã đóng, không thể gửi thêm phản hồi');
    }
    if (actor.role === ROLES.CUSTOMER && existing.status === 'RESOLVED') {
      throw new ApiError(
        409,
        'TICKET_RESOLVED',
        'Yêu cầu đã được giải quyết. Vui lòng tạo yêu cầu mới nếu cần hỗ trợ thêm.',
      );
    }

    const trimmedBody = String(body ?? '').trim();
    if (!trimmedBody || trimmedBody.length > 2000) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Nội dung tin nhắn phải từ 1 đến 2000 ký tự');
    }

    this._checkMessageSpamLimit(actor.id, ticketId);

    const result = await this.supportRepository.addMessage(ticketId, {
      senderId: actor.id,
      senderRole: actor.role,
      body: trimmedBody,
      clientMessageId: clientMessageId?.trim() || null,
      autoClaimIfOpen: canManageSupport(actor),
      requestId: context.requestId ?? null,
    });
    if (result.outcome === 'NOT_FOUND') {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Không tìm thấy yêu cầu hỗ trợ');
    }
    if (result.outcome === 'TICKET_CLOSED') {
      throw new ApiError(409, 'TICKET_CLOSED', 'Yêu cầu đã đóng, không thể gửi thêm phản hồi');
    }

    if (!result.deduplicated) {
      this.realtimePublisher?.publishMessageCreated?.({
        ticket: result.ticket,
        message: result.message,
      });
    }
    return result;
  }

  async updateTicketStatus(ticketId, actor, payload = {}, context = {}) {
    const existing = await this.supportRepository.getTicketDetail(ticketId, actor?.id ?? null);
    if (!existing) {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Không tìm thấy yêu cầu hỗ trợ');
    }

    if (payload.status !== undefined) {
      if (payload.status === existing.status) {
        if (payload.category === undefined && payload.priority === undefined && payload.resolution_note === undefined) {
          throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Yêu cầu đang ở trạng thái ${existing.status}`);
        }
      } else {
        const allowed = ALLOWED_STATUS_TRANSITIONS[existing.status];
        if (!allowed || !allowed.has(payload.status)) {
          throw new ApiError(
            409,
            'INVALID_STATUS_TRANSITION',
            `Không thể chuyển trạng thái từ ${existing.status} sang ${payload.status}`,
          );
        }
      }
    }

    const result = await this.supportRepository.updateStatus(ticketId, {
      actorId: actor.id,
      status: payload.status ?? null,
      category: payload.category ?? null,
      priority: payload.priority ?? null,
      resolutionNote: payload.resolution_note !== undefined ? payload.resolution_note?.trim() || null : null,
      note: payload.note?.trim() || null,
      requestId: context.requestId ?? null,
    });
    if (result.outcome === 'NOT_FOUND') {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Không tìm thấy yêu cầu hỗ trợ');
    }
    this.realtimePublisher?.publishTicketUpdated?.({ ticket: result.ticket });
    return result.ticket;
  }

  async closeTicket(ticketId, actor, payload = {}, context = {}) {
    const existing = await this.supportRepository.getTicketDetail(ticketId, actor?.id ?? null);
    assertTicketAccess(existing, actor);

    if (existing.status === 'CLOSED') {
      throw new ApiError(409, 'TICKET_CLOSED', 'Yêu cầu hỗ trợ này đã được đóng trước đó');
    }

    const defaultNote =
      actor?.role === ROLES.CUSTOMER
        ? 'Khách hàng xác nhận đóng yêu cầu'
        : 'Nhân viên hỗ trợ đã đóng yêu cầu';
    const result = await this.supportRepository.updateStatus(ticketId, {
      actorId: actor.id,
      status: 'CLOSED',
      note: payload.note?.trim() || defaultNote,
      requestId: context.requestId ?? null,
    });
    if (result.outcome === 'NOT_FOUND') {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Không tìm thấy yêu cầu hỗ trợ');
    }
    this.realtimePublisher?.publishTicketUpdated?.({ ticket: result.ticket });
    return result.ticket;
  }
}
