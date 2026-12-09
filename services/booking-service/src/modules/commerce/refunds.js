import { z } from 'zod';
import { hasPermission, normalizeRole, PERMISSIONS } from '../../config/rbac.js';
import { CANCEL_BEFORE_HOURS, CHECK_IN_HOUR } from '../../utils/stay.js';
import { ApiError } from '../../utils/errors.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
const keySchema = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/);
const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  booking_id: uuid.optional(),
  filter: z.enum(['ALL', 'ELIGIBLE', 'REFUNDED']).default('ALL'),
}).strict();

function getActor(req, permission) {
  const parsed = uuid.safeParse(req.user?.id);
  if (!parsed.success) throw new ApiError(401, 'INVALID_TOKEN', 'JWT không có user ID hợp lệ');
  const role = normalizeRole(req.user?.role);
  if (!role || !hasPermission(role, permission)) {
    throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác hoàn tiền');
  }
  return { id: parsed.data, role };
}

const ineligibleMessages = {
  PAYMENT_NOT_REFUNDABLE: 'Chỉ hoàn giao dịch MOCK đã thanh toán bằng VND.',
  BOOKING_NOT_CONFIRMED: 'Booking không ở trạng thái có thể hoàn tiền và hủy.',
  STAY_EXISTS: 'Booking đã có hồ sơ nhận hoặc trả phòng.',
  CANCELLATION_WINDOW_PASSED: 'Chỉ hoàn tiền trước giờ nhận phòng ít nhất 24 giờ.',
  SERVICE_ORDER_EXISTS: 'Booking còn đơn dịch vụ cần xử lý trước khi hoàn tiền.',
};

const paymentView = `
  SELECT p.id AS payment_id, b.id AS booking_id, b.booking_code, b.status AS booking_status,
    p.amount::text AS amount, p.currency, p.provider, p.status AS payment_status, p.paid_at,
    p.created_at, p.provider_transaction_id,
    CASE WHEN r.id IS NOT NULL THEN 'REFUND_ALREADY_EXISTS'
      WHEN p.status <> 'SUCCEEDED' OR p.currency <> 'VND' OR p.provider <> 'MOCK'
        OR p.amount <> b.total_price THEN 'PAYMENT_NOT_REFUNDABLE'
      WHEN b.status <> 'CONFIRMED' THEN 'BOOKING_NOT_CONFIRMED'
      WHEN booking.refund_has_stay(b.id) THEN 'STAY_EXISTS'
      WHEN clock_timestamp() > ((b.check_in_date + make_time(${CHECK_IN_HOUR}, 0, 0)
        - make_interval(hours => ${CANCEL_BEFORE_HOURS})) AT TIME ZONE 'Asia/Ho_Chi_Minh')
        THEN 'CANCELLATION_WINDOW_PASSED'
      WHEN EXISTS (SELECT 1 FROM booking.service_orders o
        WHERE o.booking_id = b.id AND o.status <> 'CANCELLED') THEN 'SERVICE_ORDER_EXISTS'
      ELSE NULL
    END AS blocker,
    CASE WHEN r.id IS NOT NULL
      THEN (to_jsonb(r) - 'idempotency_key') || jsonb_build_object('amount', r.amount::text, 'booking_id', b.id)
    END AS refund
  FROM booking.payments p
  JOIN booking.bookings b ON b.id = p.booking_id AND b.user_id = p.user_id
  LEFT JOIN booking.refunds r ON r.payment_id = p.id`;
const refundColumns = 'id, payment_id, amount::text, currency, provider, status, actor_id, reason, created_at, completed_at';

async function replay(db, { id }, paymentId, key, reason) {
  const { rows: [existing] } = await db.query(`SELECT ${refundColumns},
    (SELECT p.booking_id FROM booking.payments p WHERE p.id = r.payment_id) AS booking_id
    FROM booking.refunds r WHERE actor_id = $1 AND idempotency_key = $2`, [id, key]);
  if (!existing) return null;
  if (existing.payment_id !== paymentId || existing.reason !== reason) {
    throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung hoàn tiền khác');
  }
  return { refund: existing, eventId: null, replayed: true };
}

function publicRefund(refund, audit) {
  if (!refund || audit) return refund;
  const { actor_id: _actor, reason: _reason, ...data } = refund;
  return data;
}

export function createRefundController({ repository, bookingService, dispatchAfterCommit }) {
  return {
    own: async (req, res) => {
      const actor = getActor(req, PERMISSIONS.BOOKINGS_READ_OWN);
      const { rows: [result] } = await repository.pool.query(`
        SELECT CASE WHEN p.id IS NOT NULL
          THEN (to_jsonb(r) - 'idempotency_key') || jsonb_build_object('amount', r.amount::text, 'booking_id', b.id)
        END AS refund
        FROM booking.bookings b
        LEFT JOIN booking.payments p ON p.booking_id = b.id AND p.user_id = b.user_id
          AND EXISTS (SELECT 1 FROM booking.refunds x WHERE x.payment_id = p.id)
        LEFT JOIN booking.refunds r ON r.payment_id = p.id
        WHERE b.id = $1 AND b.user_id = $2`, [uuid.parse(req.params.id), actor.id]);
      if (!result) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
      res.json({ data: publicRefund(result.refund, false) });
    },

    list: async (req, res) => {
      const actor = getActor(req, PERMISSIONS.PAYMENTS_READ);
      const { page, limit, booking_id, filter } = listSchema.parse(req.query);
      const { rows } = await repository.pool.query(`WITH payments AS (
        ${paymentView} WHERE ($1::uuid IS NULL OR b.id = $1)
      )
      SELECT * FROM payments
        WHERE $2 = 'ALL' OR ($2 = 'ELIGIBLE' AND blocker IS NULL)
          OR ($2 = 'REFUNDED' AND refund IS NOT NULL)
        ORDER BY created_at DESC, payment_id DESC LIMIT $3 OFFSET $4`,
      [booking_id ?? null, filter, limit + 1, (page - 1) * limit]);
      const data = rows.slice(0, limit).map(({ blocker, refund, ...row }) => ({
        ...row,
        eligibility: { eligible: blocker === null, blocker },
        refund: publicRefund(refund, hasPermission(actor.role, PERMISSIONS.PAYMENTS_MANAGE)),
      }));
      res.json({ data, meta: { page, limit, has_more: rows.length > limit } });
    },

    create: async (req, res) => {
      const actor = getActor(req, PERMISSIONS.PAYMENTS_MANAGE);
      const paymentId = uuid.parse(req.params.id);
      const key = keySchema.parse(req.get('Idempotency-Key'));
      const { reason } = bodySchema.parse(req.body);
      const result = await repository.transaction(async (db) => {
        const existing = await replay(db, actor, paymentId, key, reason);
        if (existing) return existing;
        const { rows: [payment] } = await db.query('SELECT booking_id FROM booking.payments WHERE id = $1', [paymentId]);
        const booking = payment && await repository.findBooking(db, payment.booking_id);
        if (!booking) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');

        // A concurrent request can finish while this request waits for the booking.
        const afterLock = await replay(db, actor, paymentId, key, reason);
        if (afterLock) return afterLock;
        await db.query('SELECT id FROM booking.payments WHERE id = $1 FOR UPDATE', [paymentId]);
        const { rows: [view] } = await db.query(`${paymentView} WHERE p.id = $1`, [paymentId]);
        if (!view) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');
        if (view.refund) throw new ApiError(409, 'REFUND_ALREADY_EXISTS', 'Thanh toán đã được hoàn tiền');
        if (view.blocker) throw new ApiError(409, 'REFUND_NOT_ELIGIBLE', ineligibleMessages[view.blocker]);

        // The conflict clause also handles the same actor/key racing on another booking.
        const { rows: [refund] } = await db.query(`WITH decision AS (SELECT clock_timestamp() AS at)
          INSERT INTO booking.refunds
            (payment_id, amount, currency, provider, status, actor_id, idempotency_key, reason, created_at, completed_at)
          SELECT p.id, p.amount, p.currency, p.provider, p.status, $2, $3, $4, at, at
          FROM booking.payments p CROSS JOIN decision WHERE p.id = $1
          ON CONFLICT (actor_id, idempotency_key) DO NOTHING RETURNING ${refundColumns}`, [paymentId, actor.id, key, reason]);
        if (!refund) return replay(db, actor, paymentId, key, reason);

        const { eventId } = await bookingService.cancelLockedBooking(db, booking, 'Đã hoàn tiền MOCK', actor.role);
        return { refund: { ...refund, booking_id: booking.id }, eventId, replayed: false };
      });
      await dispatchAfterCommit(result.eventId, req.requestId);
      if (result.replayed) res.set('Idempotency-Replayed', 'true');
      res.status(result.replayed ? 200 : 201).json({ data: result.refund });
    },
  };
}
