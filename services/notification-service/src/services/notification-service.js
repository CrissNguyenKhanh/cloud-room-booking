import { ApiError } from '../utils/errors.js';
import { normalizeRole, ROLES } from '../config/rbac.js';

function formatBookingDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function trimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function callerText(value, fallback) {
  return trimmedString(value) ? value : fallback;
}

function hasAdminRole(actor) {
  return normalizeRole(actor?.role) === ROLES.ADMIN;
}

function isCustomerCancelledBy(value) {
  const upper = trimmedString(value).toUpperCase();
  return upper === 'USER' || upper === ROLES.CUSTOMER;
}

function buildCreatedAdminMessage({ bookingCode, roomName, checkInDate, checkOutDate }) {
  const subject = bookingCode ? `Đơn ${bookingCode} vừa được tạo` : 'Có đơn đặt phòng mới';
  const room = roomName ? ` cho phòng ${roomName}` : '';
  const stay = checkInDate && checkOutDate ? ` từ ${checkInDate} đến ${checkOutDate}` : '';
  return `${subject}${room}${stay}.`;
}

function buildCancelledAdminMessage({ bookingCode, roomName, reason }) {
  const subject = bookingCode
    ? `Đơn ${bookingCode}${roomName ? ` cho phòng ${roomName}` : ''}`
    : roomName ? `Đặt phòng cho phòng ${roomName}` : 'Đặt phòng';
  return `${subject} đã được khách hủy.${reason ? ` Lý do: ${reason}` : ''}`;
}

function isAdminVisibleEvent(event, payload) {
  if (event.event_type === 'BOOKING_CREATED' || event.event_type === 'STAY_CHECKED_OUT') return true;
  return event.event_type === 'BOOKING_CANCELLED' && isCustomerCancelledBy(payload.cancelled_by);
}

function notificationForActor(notification, actor) {
  if (!hasAdminRole(actor) || !notification.admin_visible) return notification;
  const payload = { ...notification.payload };
  return {
    ...notification,
    payload: {
      ...payload,
      title: callerText(payload.admin_title, payload.title),
      message: callerText(payload.admin_message, payload.message),
    },
  };
}

export function buildNotificationPayload(event) {
  const payload = { ...event.payload };

  if (event.event_type === 'BOOKING_CREATED') {
    const bookingDate = formatBookingDate(payload.booking_date);
    const checkInDate = formatBookingDate(payload.check_in_date);
    const checkOutDate = formatBookingDate(payload.check_out_date);
    const bookingCode = trimmedString(payload.booking_code);
    const roomName = trimmedString(payload.room_name);
    let generatedMessage = 'Đặt phòng của bạn đã được xác nhận.';

    if (bookingDate) {
      generatedMessage = `Đặt phòng của bạn ngày ${bookingDate} đã được xác nhận.`;
    } else if (checkInDate && checkOutDate) {
      generatedMessage = roomName
        ? `Phòng ${roomName} đã được xác nhận từ ${checkInDate} đến ${checkOutDate}.`
        : `Đặt phòng của bạn đã được xác nhận từ ${checkInDate} đến ${checkOutDate}.`;
    }

    return {
      ...payload,
      title: payload.title ?? 'Đặt phòng thành công',
      message: payload.message ?? generatedMessage,
      admin_title: callerText(payload.admin_title, 'Có đơn đặt phòng mới'),
      admin_message: callerText(payload.admin_message, buildCreatedAdminMessage({
        bookingCode,
        roomName,
        checkInDate,
        checkOutDate,
      })),
    };
  }

  if (event.event_type === 'BOOKING_CANCELLED') {
    const reason = trimmedString(payload.reason);
    const bookingCode = trimmedString(payload.booking_code);
    const roomName = trimmedString(payload.room_name);
    let generatedMessage = 'Đặt phòng của bạn đã được hủy.';

    if (reason) {
      if (bookingCode) generatedMessage = `Đơn ${bookingCode} đã được hủy. Lý do: ${reason}`;
      else if (roomName) generatedMessage = `Phòng ${roomName} đã được hủy. Lý do: ${reason}`;
      else generatedMessage = `Đặt phòng của bạn đã được hủy. Lý do: ${reason}`;
    }

    const notificationPayload = {
      ...payload,
      title: payload.title ?? 'Đặt phòng đã bị hủy',
      message: payload.message ?? generatedMessage,
    };
    if (isCustomerCancelledBy(payload.cancelled_by)) {
      notificationPayload.admin_title = callerText(payload.admin_title, 'Khách đã hủy đặt phòng');
      notificationPayload.admin_message = callerText(payload.admin_message, buildCancelledAdminMessage({
        bookingCode,
        roomName,
        reason,
      }));
    }
    return notificationPayload;
  }

  if (event.event_type === 'STAY_CHECKED_OUT') {
    const bookingCode = trimmedString(payload.booking_code ?? payload.bookingCode);
    const roomName = trimmedString(payload.room_name ?? payload.roomName);
    const roomNumber = trimmedString(payload.room_number ?? payload.roomNumber);
    const roomLabel = roomNumber && roomName ? `${roomNumber} (${roomName})` : (roomName || roomNumber);
    const subject = bookingCode ? `Đơn ${bookingCode}` : 'Kỳ lưu trú của bạn';
    const roomPart = roomLabel ? ` tại phòng ${roomLabel}` : '';
    return {
      ...payload,
      title: payload.title ?? 'Đã hoàn tất trả phòng',
      message: payload.message ?? `${subject}${roomPart} đã hoàn tất trả phòng. Cảm ơn bạn đã lưu trú tại CloudStay.`,
      admin_title: callerText(payload.admin_title, 'Khách đã trả phòng'),
      admin_message: callerText(
        payload.admin_message,
        `${bookingCode ? `Đơn ${bookingCode}` : 'Một kỳ lưu trú'}${roomPart} vừa hoàn tất trả phòng và đã tạo nhiệm vụ dọn phòng.`,
      ),
    };
  }

  return payload;
}

export class NotificationService {
  constructor(repository, realtime = null) {
    this.repository = repository;
    this.realtime = realtime;
  }

  async receive(event) {
    const payload = buildNotificationPayload(event);
    const adminVisible = isAdminVisibleEvent(event, payload);
    const result = await this.repository.create({
      ...event,
      payload,
      adminVisible,
    });
    if (result.created && this.realtime?.publishNotificationCreated) {
      try {
        await this.realtime.publishNotificationCreated({
          notificationId: result.notification.id,
          eventType: event.event_type,
          userId: event.user_id,
          adminVisible: Boolean(result.notification.admin_visible ?? adminVisible),
        });
      } catch (error) {
        console.error(JSON.stringify({
          timestamp: new Date().toISOString(),
          service: 'notification-service',
          event: 'realtime_publish_failed',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        }));
      }
    }
    return result;
  }

  async list(actor, query = {}) {
    const isAdmin = hasAdminRole(actor);
    const status = query.status ?? 'all';
    const type = query.type ?? null;
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;

    if (this.repository.listNotifications && this.repository.countUnread) {
      const [{ notifications, total }, unreadCount] = await Promise.all([
        this.repository.listNotifications({
          actorId: actor.id,
          isAdmin,
          status,
          type,
          page,
          limit,
        }),
        this.repository.countUnread({ actorId: actor.id, isAdmin }),
      ]);
      return {
        data: notifications.map((notification) => notificationForActor(notification, actor)),
        meta: { page, limit, total, unread_count: unreadCount },
      };
    }

    const allNotifications = isAdmin
      ? await this.repository.listForAdmin(actor.id)
      : await this.repository.listByUser(actor.id);
    const unreadCount = allNotifications.filter((item) => !item.read_at).length;
    const filtered = allNotifications.filter((item) => {
      if (type && item.type !== type) return false;
      if (status === 'unread') return !item.read_at;
      if (status === 'read') return Boolean(item.read_at);
      return true;
    });
    const paged = filtered.slice((page - 1) * limit, page * limit);
    return {
      data: paged.map((notification) => notificationForActor(notification, actor)),
      meta: { page, limit, total: filtered.length, unread_count: unreadCount },
    };
  }

  async unreadCount(actor) {
    const isAdmin = hasAdminRole(actor);
    if (this.repository.countUnread) {
      return { unread_count: await this.repository.countUnread({ actorId: actor.id, isAdmin }) };
    }
    const items = isAdmin
      ? await this.repository.listForAdmin(actor.id)
      : await this.repository.listByUser(actor.id);
    return { unread_count: items.filter((item) => !item.read_at).length };
  }

  async markRead(id, actor) {
    const result = hasAdminRole(actor)
      ? await this.repository.markReadByAdmin(id, actor.id)
      : await this.repository.markRead(id, actor.id);
    if (!result) throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Không tìm thấy thông báo');
    return notificationForActor(result, actor);
  }

  async markAllRead(actor) {
    const isAdmin = hasAdminRole(actor);
    if (this.repository.markAllRead) {
      return this.repository.markAllRead({ actorId: actor.id, isAdmin });
    }
    const items = isAdmin
      ? await this.repository.listForAdmin(actor.id)
      : await this.repository.listByUser(actor.id);
    const unread = items.filter((item) => !item.read_at);
    for (const item of unread) {
      if (isAdmin) await this.repository.markReadByAdmin(item.id, actor.id);
      else await this.repository.markRead(item.id, actor.id);
    }
    return { updated_count: unread.length, unread_count: 0 };
  }
}
