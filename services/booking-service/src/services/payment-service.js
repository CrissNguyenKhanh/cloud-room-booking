import { ApiError } from '../utils/errors.js';

const PROVIDER = 'MOCK';
const CURRENCY = 'VND';
const EXPIRED_REASON = 'Mock payment exceeded its recovery deadline';
const PROVIDER_TIMEOUT = { success: false, failureReason: 'Mock payment provider timed out' };

export class PaymentService {
  constructor(repository, provider, { providerTimeoutMs = 2000 } = {}) {
    this.repository = repository;
    this.provider = provider;
    this.providerTimeoutMs = providerTimeoutMs;
  }

  async create(userId, bookingId, idempotencyKey, providerName = PROVIDER) {
    if (providerName !== PROVIDER) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Nhà cung cấp thanh toán không hợp lệ');
    }

    let prepared;
    try {
      prepared = await this.prepare(userId, bookingId, idempotencyKey);
    } catch (error) {
      if (error.code !== '23505') throw error;
      prepared = await this.resolveUniqueConflict(userId, bookingId, idempotencyKey, error);
    }

    if (!prepared.created) return prepared;

    const outcome = await this.charge({
      paymentId: prepared.payment.id,
      bookingId: prepared.payment.booking_id,
      bookingCode: prepared.bookingCode,
      amount: prepared.payment.amount,
      currency: prepared.payment.currency,
      scenario: prepared.scenario
    });

    const payment = await this.finalize(
      prepared.payment.booking_id,
      prepared.payment.id,
      outcome
    );

    return { payment, created: true, replayed: false };
  }

  async charge(input) {
    const started = performance.now();
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(PROVIDER_TIMEOUT), this.providerTimeoutMs);
    });
    try {
      const outcome = await Promise.race([this.provider.charge(input), timeout]);
      return performance.now() - started >= this.providerTimeoutMs ? PROVIDER_TIMEOUT : outcome;
    } catch {
      return performance.now() - started >= this.providerTimeoutMs
        ? PROVIDER_TIMEOUT : { success: false, failureReason: 'Mock payment provider failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  async prepare(userId, bookingId, idempotencyKey) {
    return this.repository.transaction(async (db) => {
      const booking = await this.getPayableBooking(db, bookingId, userId);
      const existing = await this.repository.findPaymentByIdempotency(db, userId, idempotencyKey);
      if (existing) return this.resolveExisting(db, existing, booking.id);

      const active = await this.repository.findActivePayment(db, bookingId, true);
      if (active) return { payment: active, created: false, replayed: false };

      let scenario = this.provider.scenarioFor?.(bookingId) ?? 'SUCCESS';
      if (scenario === 'FAIL_ONCE') {
        scenario = await this.repository.hasPaymentAttempts(db, bookingId) ? 'SUCCESS' : 'FAILURE';
      }

      const payment = await this.repository.insertPendingPayment(db, {
        bookingId,
        userId,
        provider: PROVIDER,
        amount: booking.total_price,
        currency: CURRENCY,
        idempotencyKey
      });
      return { payment, bookingCode: booking.booking_code, created: true, replayed: false, scenario };
    });
  }

  async resolveUniqueConflict(userId, bookingId, idempotencyKey, originalError) {
    return this.repository.transaction(async (db) => {
      const booking = await this.getPayableBooking(db, bookingId, userId);
      const existing = await this.repository.findPaymentByIdempotency(db, userId, idempotencyKey);
      if (existing) return this.resolveExisting(db, existing, booking.id);
      const active = await this.repository.findActivePayment(db, booking.id, true);
      if (active) return { payment: active, created: false, replayed: false };
      throw originalError;
    });
  }

  async getLatest(userId, bookingId) {
    const booking = await this.repository.getBookingView(this.repository.pool, bookingId);
    if (!booking || booking.user_id !== userId) {
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
    }
    return this.repository.getLatestPayment(this.repository.pool, bookingId);
  }

  async finalize(bookingId, paymentId, outcome) {
    return this.repository.transaction(async (db) => {
      const booking = await this.repository.findBookingForPayment(db, bookingId);
      const payment = await this.repository.getPayment(db, paymentId, true);
      if (!payment || payment.booking_id !== bookingId) throw new Error('Payment could not be finalized');
      if (payment.status !== 'PENDING') return payment;
      if (booking && booking.status !== 'CANCELLED' && outcome?.success && outcome.transactionId) {
        const succeeded = await this.repository.markPaymentSucceeded(db, paymentId, outcome.transactionId);
        return succeeded ?? this.repository.markPaymentFailed(db, paymentId, EXPIRED_REASON);
      }
      const reason = booking?.status === 'CANCELLED'
        ? 'Booking was cancelled before payment completed'
        : String(outcome?.failureReason || 'Mock payment provider failed').slice(0, 500);
      return this.repository.markPaymentFailed(db, paymentId, reason);
    });
  }

  async recoverDemoPayment(paymentId, fixtures) {
    const { pool } = this.repository;
    const payment = await this.repository.getPayment(pool, paymentId);
    if (!payment || !fixtures.has(payment.booking_id)) return null;
    return this.repository.transaction(async (db) => {
      const booking = await this.repository.findBookingForPayment(db, payment.booking_id);
      if (!booking) return null;
      return this.recoverPending(db, payment);
    });
  }

  async getPayableBooking(db, bookingId, userId) {
    const booking = await this.repository.findBookingForPayment(db, bookingId);
    if (!booking || booking.user_id !== userId) {
      throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
    }
    if (booking.status === 'CANCELLED') {
      throw new ApiError(409, 'BOOKING_NOT_PAYABLE', 'Đặt phòng đã hủy không thể thanh toán');
    }
    if (booking.total_price <= 0) {
      throw new ApiError(409, 'BOOKING_NOT_PAYABLE', 'Đặt phòng không có số tiền hợp lệ để thanh toán');
    }
    return booking;
  }

  async resolveExisting(db, payment, bookingId) {
    if (payment.booking_id !== bookingId) {
      throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã được dùng cho đặt phòng khác');
    }
    const recovered = payment.status === 'PENDING' ? await this.recoverPending(db, payment) : null;
    return { payment: recovered ?? payment, created: false, replayed: true };
  }

  async recoverPending(db, payment) {
    const current = await this.repository.getPayment(db, payment.id, true);
    if (current?.status !== 'PENDING' || current.provider !== PROVIDER) return null;
    return this.repository.expirePendingPayment(db, current.id, EXPIRED_REASON);
  }
}
