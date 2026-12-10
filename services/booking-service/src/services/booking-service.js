import { randomUUID } from 'node:crypto';
import { ApiError } from '../utils/errors.js';
import { offerSelected, priceChanged } from '../modules/commerce/promotion-pricing.js';
import { bookingRequestHash } from '../utils/request-hash.js';
import { addDays, bookedNights, canCancel, freeRanges, nightsBetween, todayInVietnam } from '../utils/stay.js';

const withoutHash = ({ request_hash: _hash, ...booking }) => booking;

export function normalizeEquipment(values = []) {
  const seen = new Set();
  return values.map((value) => String(value).trim().replace(/\s+/g, ' ')).filter((value) => {
    const key = value.toLocaleLowerCase('vi');
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function canCustomerReschedule(booking, now) {
  const stayActiveOrDone = ['CHECKED_IN', 'CHECKED_OUT'].includes(booking.stay_status);
  const hasDiscount = Boolean(booking.pricing || booking.promotion_id || booking.voucher_id || booking.pricing_snapshot);
  return booking.status === 'CONFIRMED' && !stayActiveOrDone && !hasDiscount
    && booking.payment_status !== 'PENDING' && canCancel(booking.check_in_date, now);
}

export class BookingService {
  constructor(repository, identityClient, clock = () => new Date(), pricing) {
    this.repository = repository; this.identityClient = identityClient; this.clock = clock; this.pricing = pricing;
  }

  // ---------- Phòng ----------
  async searchRooms(query) {
    const hasStay = Boolean(query.check_in && query.check_out);
    const nights = hasStay ? nightsBetween(query.check_in, query.check_out) : null;
    const { rooms, total } = await this.repository.searchRooms({
      checkIn: query.check_in, checkOut: query.check_out, guests: query.guests, roomType: query.room_type,
      minPrice: query.min_price, maxPrice: query.max_price, amenities: query.amenities, page: query.page, limit: query.limit
    });
    const data = hasStay
      ? rooms.map((room) => ({ ...room, nights, total_price: room.price_per_night * nights, available: true }))
      : rooms;
    const meta = { page: query.page, limit: query.limit, total };
    if (hasStay) Object.assign(meta, { check_in: query.check_in, check_out: query.check_out, nights });
    return { data, meta };
  }

  async listAmenities() {
    return this.repository.listAmenities();
  }

  async getRoomDetail(id, { check_in: checkIn, check_out: checkOut }) {
    const room = await this.repository.getRoom(id);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    if (!checkIn || !checkOut) return room;
    const nights = nightsBetween(checkIn, checkOut);
    const available = await this.repository.isRoomAvailable(id, checkIn, checkOut);
    return { ...room, stay: { check_in: checkIn, check_out: checkOut, nights, total_price: room.price_per_night * nights, available } };
  }

  // Lịch phòng cho date picker: những ngày (đêm) đã có người đặt trong cửa sổ [from, to).
  async getUnavailableDates(roomId, { from, to }) {
    const room = await this.repository.getRoom(roomId);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    const start = from ?? todayInVietnam(this.clock());
    const end = to ?? addDays(start, 90);
    const ranges = await this.repository.listBookedRanges(roomId, start, end);
    return {
      room_id: roomId, from: start, to: end,
      booked_ranges: ranges.map((range) => ({ check_in: range.check_in_date, check_out: range.check_out_date })),
      unavailable_dates: bookedNights(ranges, start, end)
    };
  }

  // Gợi ý khi khoảng ngày khách chọn không còn phòng: các khoảng con còn trống của chính phòng đó
  // (ví dụ muốn 10-15 nhưng chỉ 10-12 và 14-15 còn trống) và các phòng khác còn trống đủ khoảng ngày.
  async getAlternatives(roomId, { check_in: checkIn, check_out: checkOut, guests }) {
    const room = await this.repository.getRoom(roomId);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    const nights = nightsBetween(checkIn, checkOut);
    const ranges = await this.repository.listBookedRanges(roomId, checkIn, checkOut);
    const available = ranges.length === 0;
    const priced = (range) => {
      const count = nightsBetween(range.check_in, range.check_out);
      return { ...range, nights: count, total_price: room.price_per_night * count };
    };
    const requested = { check_in: checkIn, check_out: checkOut, nights, total_price: room.price_per_night * nights, available };
    if (available) return { requested, same_room_ranges: [], other_rooms: [] };

    const { rooms } = await this.repository.searchRooms({
      checkIn, checkOut, guests: guests ?? room.capacity, page: 1, limit: 6
    });
    return {
      requested,
      same_room_ranges: freeRanges(checkIn, checkOut, ranges).map(priced),
      other_rooms: rooms.filter((other) => other.id !== roomId).slice(0, 5)
        .map((other) => ({ ...other, nights, total_price: other.price_per_night * nights, available: true }))
    };
  }

  async getSimilarRooms(roomId, { check_in: checkIn, check_out: checkOut, limit = 4 }) {
    const room = await this.repository.getRoom(roomId);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    return this.repository.listSimilarRooms(room, { checkIn, checkOut, limit });
  }

  // ---------- Đặt phòng ----------
  async quote(userId, payload) {
    return this.repository.transaction(async (db) => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const room = await this.repository.findActiveRoom(db, payload.room_id, false);
      if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng đang hoạt động');
      if (payload.guests > room.capacity) {
        throw new ApiError(400, 'GUESTS_EXCEED_CAPACITY', 'Số khách vượt quá sức chứa của phòng');
      }
      return this.pricing.calculate(db, payload, userId, room, nightsBetween(payload.check_in_date, payload.check_out_date));
    });
  }

  async create(userId, payload, idempotencyKey, requestId, options = {}) {
    await this.identityClient.assertActive(userId, requestId, options.expectedSessionVersion);
    const requestHash = bookingRequestHash(payload);
    const confirmPrice = Boolean(payload.price_confirmation || offerSelected(payload));
    try {
      return await this.repository.transaction(async (db) => {
        const existing = await this.repository.findIdempotent(db, userId, idempotencyKey, true);
        if (existing) {
          if (existing.request_hash !== requestHash) throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng với nội dung khác');
          return { booking: withoutHash(existing), replayed: true, eventId: null };
        }

        const room = await this.repository.findActiveRoom(db, payload.room_id, confirmPrice ? 'share' : 'update');
        if (!room && confirmPrice) throw priceChanged();
        if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng đang hoạt động');
        if (payload.guests > room.capacity && confirmPrice) throw priceChanged();
        if (payload.guests > room.capacity) {
          throw new ApiError(400, 'GUESTS_EXCEED_CAPACITY', 'Số khách vượt quá sức chứa của phòng');
        }

        if (await this.repository.hasMaintenanceConflict(db, room.id, payload.check_in_date, payload.check_out_date)) {
          throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Room is blocked for maintenance during these dates');
        }
        const nights = nightsBetween(payload.check_in_date, payload.check_out_date);
        const confirmed = confirmPrice
          ? await this.pricing.calculate(db,payload,userId,room,nights,{locked:true}).catch((error) => {
            if (error instanceof ApiError && error.status === 409) throw priceChanged();
            throw error;
          })
          : { totalPrice:room.price_per_night * nights };
        const bookingCode = `BK-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
        const booking = await this.repository.insertBooking(db, {
          roomId: payload.room_id,
          userId,
          checkInDate: payload.check_in_date,
          checkOutDate: payload.check_out_date,
          guests: payload.guests,
          nights,
          pricePerNight: room.price_per_night,
          totalPrice: confirmed.totalPrice,
          ...(confirmed.pricing && { pricing:confirmed.pricing }),
          bookingCode,
          idempotencyKey,
          requestHash
        });
        const event = await this.repository.insertOutbox(db, {
          eventType: 'BOOKING_CREATED',
          aggregateId: booking.id,
          userId,
          payload: {
            booking_id: booking.id,
            booking_code: booking.booking_code,
            room_id: booking.room_id,
            room_name: booking.room_name,
            check_in_date: booking.check_in_date,
            check_out_date: booking.check_out_date,
            guests: booking.guests,
            nights: booking.nights,
            total_price: booking.total_price
          }
        });
        return { booking, replayed: false, eventId: event.event_id };
      });
    } catch (error) {
      if (error.code === '23505') {
        const existing = await this.repository.findIdempotent(this.repository.pool, userId, idempotencyKey, false);
        if (existing) {
          if (existing.request_hash === requestHash) return { booking: withoutHash(existing), replayed: true, eventId: null };
          throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng với nội dung khác');
        }
        throw error;
      }
      if (error.constraint === 'booking_discount_window') throw priceChanged();
      if (error.code === '23P01') {
        throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Phòng đã được đặt trong khoảng thời gian này');
      }
      throw error;
    }
  }

  async createWalkIn(user, payload, idempotencyKey) {
    const requestHash = bookingRequestHash(payload);
    try {
      return await this.repository.transaction(async (db) => {
        if (idempotencyKey) {
          const existing = await this.repository.findIdempotent(db, user.id, idempotencyKey, true);
          if (existing) {
            if (existing.request_hash !== requestHash) throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng với nội dung khác');
            const booking = payload.check_in_now ? await this.repository.getBookingView(db, existing.id) : withoutHash(existing);
            return { booking, stay: payload.check_in_now ? await this.repository.findStayForBooking(db, existing.id) : null, replayed: true, eventId: null };
          }
        }
        const room = await this.repository.findActiveRoom(db, payload.room_id);
        if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng đang hoạt động');
        if (payload.guests > room.capacity) throw new ApiError(400, 'GUESTS_EXCEED_CAPACITY', 'Số khách vượt quá sức chứa của phòng');
        if (await this.repository.hasMaintenanceConflict(db, room.id, payload.check_in_date, payload.check_out_date)) {
          throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Room is blocked for maintenance during these dates');
        }
        const nights = nightsBetween(payload.check_in_date, payload.check_out_date);
        const booking = await this.repository.insertBooking(db, {
          roomId: payload.room_id, userId: user.id, checkInDate: payload.check_in_date, checkOutDate: payload.check_out_date,
          guests: payload.guests, nights, pricePerNight: room.price_per_night, totalPrice: room.price_per_night * nights,
          bookingCode: `BK-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
          idempotencyKey: idempotencyKey || `walkin-${randomUUID()}`, requestHash,
        });
        const event = await this.repository.insertOutbox(db, { eventType: 'BOOKING_CREATED', aggregateId: booking.id,
          userId: user.id, payload: { booking_id: booking.id, booking_code: booking.booking_code, room_id: booking.room_id,
            room_name: booking.room_name, check_in_date: booking.check_in_date, check_out_date: booking.check_out_date,
            guests: booking.guests, nights: booking.nights, total_price: booking.total_price } });
        await this.repository.writeOperationLog(db, { actorId: user.id, actorRole: user.role,
          action: 'WALK_IN_BOOKING_CREATED', entityType: 'BOOKING', entityId: booking.id, roomId: room.id,
          summary: 'Walk-in booking created', metadata: { checkInNow: payload.check_in_now === true } });
        let stay = null;
        if (payload.check_in_now) {
          const readiness = await this.repository.getRoomReadiness(db, room.id);
          if (readiness?.maintenance_status === 'IN_PROGRESS' || !['CLEAN', 'INSPECTED'].includes(readiness?.housekeeping_status)) {
            throw new ApiError(409, 'ROOM_NOT_READY', 'Phòng chưa sẵn sàng để check-in');
          }
          if (await this.repository.hasActiveStay?.(db, room.id)) {
            throw new ApiError(409, 'ROOM_NOT_READY', 'Phòng đang có khách lưu trú');
          }
          stay = await this.repository.createWalkInStay(db, booking.id, room.id, user.id, payload.notes);
        }
        const currentBooking = stay ? await this.repository.getBookingView(db, booking.id) : booking;
        return { booking: currentBooking, stay, replayed: false, eventId: event.event_id };
      });
    } catch (error) {
      if (error.code === '23P01') throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Phòng đã được đặt trong khoảng thời gian này');
      if (error.code === '23505') {
        if (error.constraint === 'stays_one_active_room_uidx') {
          throw new ApiError(409, 'ROOM_NOT_READY', 'Phòng đang có khách lưu trú');
        }
        if (idempotencyKey) {
          const existing = await this.repository.findIdempotent(this.repository.pool, user.id, idempotencyKey, false);
          if (existing?.request_hash === requestHash) return { booking: payload.check_in_now ? await this.repository.getBookingView(this.repository.pool, existing.id) : withoutHash(existing),
            stay: payload.check_in_now ? await this.repository.findStayForBooking(this.repository.pool, existing.id) : null,
            replayed: true, eventId: null };
          if (existing) throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng với nội dung khác');
        }
      }
      throw error;
    }
  }

  async listMine(userId, query) {
    const { bookings, total } = await this.repository.listMine(userId, { ...query, today: todayInVietnam(this.clock()) });
    return { data: bookings.map((booking) => ({
      ...booking,
      can_reschedule: canCustomerReschedule(booking, this.clock()),
    })), meta: { page: query.page, limit: query.limit, total } };
  }

  async getMine(id, actor) {
    const booking = await this.repository.getBookingView(this.repository.pool, id);
    if (!booking || booking.user_id !== actor.id) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
    const stayActiveOrDone = ['CHECKED_IN', 'CHECKED_OUT'].includes(booking.stay_status);
    const now = this.clock();
    return { ...booking,
      can_cancel: booking.status === 'CONFIRMED' && !stayActiveOrDone
        && booking.payment_status !== 'SUCCEEDED' && canCancel(booking.check_in_date, now),
      can_reschedule: canCustomerReschedule(booking, now),
    };
  }

  async reschedule(id, actor, { check_in_date: checkInDate, check_out_date: checkOutDate }) {
    try {
      return await this.repository.transaction(async (db) => {
        const booking = await this.repository.findBooking(db, id);
        if (!booking || booking.user_id !== actor.id) {
          throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
        }
        if (booking.status !== 'CONFIRMED') {
          throw new ApiError(409, 'BOOKING_NOT_RESCHEDULABLE', 'Đơn đặt phòng không thể đổi lịch ở trạng thái hiện tại');
        }
        const stay = await this.repository.findStayForBooking(db, id);
        if (['CHECKED_IN', 'CHECKED_OUT'].includes(stay?.status ?? booking.stay_status)) {
          throw new ApiError(409, 'STAY_ALREADY_ACTIVE', 'Không thể đổi lịch khi kỳ lưu trú đã bắt đầu hoặc kết thúc');
        }
        if (booking.check_in_date === checkInDate && booking.check_out_date === checkOutDate) {
          return { booking: await this.repository.getBookingView(db, id), replayed: true };
        }
        if (booking.promotion_id || booking.voucher_id || booking.pricing_snapshot) {
          throw new ApiError(409, 'BOOKING_DISCOUNT_LOCKED', 'Đơn đặt phòng đã áp dụng ưu đãi hoặc voucher không hỗ trợ đổi lịch trực tiếp');
        }
        if (!canCancel(booking.check_in_date, this.clock())) {
          throw new ApiError(409, 'RESCHEDULE_WINDOW_PASSED', 'Đã quá hạn đổi lịch: cần đổi trước 14:00 ngày trước khi nhận phòng');
        }

        const room = await this.repository.findActiveRoom(db, booking.room_id);
        if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng đang hoạt động');

        const activePayment = await this.repository.findActivePayment(db, id, true);
        if (activePayment?.status === 'PENDING') {
          throw new ApiError(409, 'PAYMENT_IN_PROGRESS', 'Thanh toán đang được xử lý, vui lòng thử lại sau');
        }
        const paid = await this.repository.hasSuccessfulPayment(db, id);
        const nights = nightsBetween(checkInDate, checkOutDate);
        const totalPrice = Number(booking.price_per_night) * nights;
        if (paid && nights !== Number(booking.nights)) {
          throw new ApiError(409, 'RESCHEDULE_REQUIRES_PAYMENT_ADJUSTMENT', 'Số đêm mới làm thay đổi tổng tiền; cần điều chỉnh thanh toán trước khi đổi lịch');
        }
        if (await this.repository.hasMaintenanceConflict(db, room.id, checkInDate, checkOutDate)) {
          throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Phòng bị chặn bảo trì trong khoảng thời gian này');
        }

        const updated = await this.repository.rescheduleBooking(db, id, {
          checkInDate,
          checkOutDate,
          nights,
          totalPrice,
        });
        return { booking: updated, replayed: false };
      });
    } catch (error) {
      if (error.code === '23P01') {
        throw new ApiError(409, 'ROOM_UNAVAILABLE', 'Phòng đã được đặt trong khoảng thời gian này');
      }
      throw error;
    }
  }

  // Khách chỉ được hủy trước giờ nhận phòng (14:00) ít nhất 24 giờ; admin hủy bất cứ lúc nào.
  async cancel(id, actor, reason, admin = false) {
    return this.repository.transaction(async (db) => {
      const booking = await this.repository.findBooking(db, id);
      if (!booking || (!admin && booking.user_id !== actor.id)) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
      if (booking.status === 'CANCELLED') {
        return { booking: await this.repository.getBookingView(db, id), eventId: null, replayed: true };
      }
      if (await this.repository.hasSuccessfulPayment(db, id)) {
        throw new ApiError(409, 'PAID_BOOKING_CANNOT_CANCEL', 'Đặt phòng đã thanh toán, cần hoàn tiền trước khi hủy');
      }
      const existingStay = await this.repository.findStayForBooking?.(db, id);
      if (!admin && existingStay && ['CHECKED_IN', 'CHECKED_OUT'].includes(existingStay.status)) {
        throw new ApiError(409, 'STAY_ALREADY_ACTIVE', 'Không thể hủy đặt phòng đã nhận hoặc đã trả phòng');
      }
      if (!admin && !canCancel(booking.check_in_date, this.clock())) {
        throw new ApiError(409, 'CANCELLATION_WINDOW_PASSED', 'Chỉ được hủy trước giờ nhận phòng ít nhất 24 giờ');
      }
      return this.cancelLockedBooking(db, booking, reason, admin ? 'ADMIN' : 'CUSTOMER');
    });
  }

  async cancelLockedBooking(db, booking, reason, cancelledBy) {
    const id = booking.id;
    const cancelled = await this.repository.markCancelled(db, id, reason);
    const event = await this.repository.insertOutbox(db, { eventType: 'BOOKING_CANCELLED', aggregateId: id,
      userId: booking.user_id, payload: { booking_id: id, booking_code: booking.booking_code, room_id: booking.room_id,
        check_in_date: booking.check_in_date, check_out_date: booking.check_out_date, reason, cancelled_by: cancelledBy } });
    return { booking: cancelled, eventId: event.event_id, replayed: false };
  }

  // ---------- Admin ----------
  async listAllBookings(query) {
    const { bookings, total } = await this.repository.listBookings({
      status: query.status,
      roomId: query.room_id,
      userId: query.user_id,
      page: query.page,
      limit: query.limit
    });
    return { data: bookings, meta: { page: query.page, limit: query.limit, total } };
  }
  async createRoom(data) {
    try { return await this.repository.createRoom({ ...data, equipment: normalizeEquipment(data.equipment) }); } catch (error) { throw this.mapRoomError(error); }
  }
  async updateRoom(id, data) {
    if (data.equipment !== undefined) data = { ...data, equipment: normalizeEquipment(data.equipment) };
    let room;
    try { room = await this.repository.updateRoom(id, data); } catch (error) { throw this.mapRoomError(error); }
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    return room;
  }
  async listFutureRoomBookings(id) {
    const room = await this.repository.getRoom(id, true);
    if (!room) throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    return this.repository.listFutureRoomBookings(id, todayInVietnam(this.clock()));
  }
  mapRoomError(error) {
    if (error.code === '23505') return new ApiError(409, 'ROOM_ALREADY_EXISTS', 'Số phòng hoặc tên phòng đã tồn tại');
    return error;
  }
}
