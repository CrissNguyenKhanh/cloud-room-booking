import { ApiError } from '../../utils/errors.js';

export const orderStatuses = ['PLACED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const nextByStatus = {
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};
const requiresEligibleBooking = (status) => status === 'CONFIRMED' || status === 'IN_PROGRESS';
const missing = () => new ApiError(404, 'SERVICE_ORDER_NOT_FOUND', 'Không tìm thấy đơn dịch vụ');
const stale = () => new ApiError(409, 'SERVICE_ORDER_VERSION_CONFLICT', 'Đơn đã thay đổi. Hãy tải lại.');
function safeError(error) {
  if (error instanceof ApiError) throw error;
  throw new ApiError(500, 'INTERNAL_ERROR', 'Không thể xử lý đơn dịch vụ');
}

export class ServiceOrderManagementService {
  constructor(orders, booking) {
    this.orders = orders;
    this.booking = booking;
  }

  listOwn(userId, filters) { return this.orders.listOwn(userId, filters).catch(safeError); }

  listStaff(filters) { return this.orders.listStaff(filters).catch(safeError); }

  async detail(id) {
    const row = await this.orders.detail(id).catch(safeError);
    if (!row) throw missing();
    const { booking_eligible, ...order } = row;
    const allowed_transitions = nextByStatus[order.status].filter((next) =>
      !requiresEligibleBooking(next) || booking_eligible);
    return { ...order, allowed_transitions };
  }

  transition(id, actor, key, { status, expected_version, reason = null }) {
    const orders = this.orders;
    return this.booking.transaction(async (db) => {
      const bookingId = await orders.bookingId(db, id);
      if (!bookingId) throw missing();
      await orders.lockBooking(db, bookingId);
      const order = await orders.lockOrder(db, id);
      if (!order) throw missing();
      const old = await orders.replay(db, id, key);
      if (old) {
        if (old.actor_user_id !== actor || old.from_version !== expected_version ||
            old.to_status !== status || old.reason !== reason) {
          throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng cho yêu cầu khác');
        }
        return { event: old, replayed: true };
      }
      if (order.version !== expected_version) throw stale();
      if (!nextByStatus[order.status].includes(status)) {
        throw new ApiError(409, 'INVALID_SERVICE_ORDER_TRANSITION', 'Không thể chuyển sang trạng thái đã chọn');
      }
      if (requiresEligibleBooking(status) && !(await orders.bookingEligible(db, bookingId))) {
        throw new ApiError(409, 'BOOKING_NOT_ELIGIBLE', 'Booking không còn đủ điều kiện xử lý dịch vụ');
      }
      const event = await orders.transition(db, { id, from: order.status, to: status,
        version: expected_version, actor, key, reason });
      if (!event) throw stale();
      return { event, replayed: false };
    }).catch(safeError);
  }
}
