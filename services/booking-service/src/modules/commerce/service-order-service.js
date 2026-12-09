import { ApiError } from '../../utils/errors.js';

const bookingIneligible = () => new ApiError(409, 'BOOKING_NOT_ELIGIBLE', 'Booking không còn đủ điều kiện đặt dịch vụ');

function replay(order, intent) {
  if (order.booking_id !== intent.booking_id || order.service_id !== intent.service_id ||
      order.quantity !== intent.quantity) {
    throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng cho yêu cầu khác');
  }
  return { order: { ...order, status: 'PLACED' }, replayed: true };
}

function orderError(error) {
  if (error instanceof ApiError) throw error;
  const safeError = new ApiError(500, 'INTERNAL_ERROR', 'Không thể xử lý đơn dịch vụ');
  safeError.cause = error;
  throw safeError;
}

export class ServiceOrderService {
  constructor(repository, bookingRepository) {
    this.repository = repository;
    this.bookingRepository = bookingRepository;
  }

  async create(userId, key, intent) {
    const orders = this.repository;
    return this.bookingRepository.transaction(async (db) => {
      const existing = await orders.findByKey(db, userId, key);
      if (existing) return replay(existing, intent);

      const booking = await orders.lockOwnedBooking(db, intent.booking_id, userId);
      if (!booking) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking');

      const waited = await orders.findByKey(db, userId, key);
      if (waited) return replay(waited, intent);
      if (booking.status !== 'CONFIRMED' || booking.checked_out) throw bookingIneligible();

      const service = await orders.lockService(db, intent.service_id);
      if (!service) throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Không tìm thấy dịch vụ');
      if (service.status !== 'AVAILABLE') {
        throw new ApiError(409, 'SERVICE_UNAVAILABLE', 'Dịch vụ hiện không khả dụng');
      }

      const order = await orders.insert(db, userId, key, intent);
      if (order) return { order, replayed: false };

      // READ COMMITTED takes a new snapshot here to see a concurrent winner.
      const winner = await orders.findByKey(db, userId, key);
      if (winner) return replay(winner, intent);
      throw bookingIneligible();
    }).catch(orderError);
  }

  async getOwn(userId, id) {
    const order = await this.repository.findOwned(id, userId).catch(orderError);
    if (!order) throw new ApiError(404, 'SERVICE_ORDER_NOT_FOUND', 'Không tìm thấy đơn dịch vụ');
    return order;
  }
}
