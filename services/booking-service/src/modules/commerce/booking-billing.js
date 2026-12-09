import { z } from 'zod';
import { hasPermission, normalizeRole, PERMISSIONS } from '../../config/rbac.js';
import { ApiError } from '../../utils/errors.js';

const uuid = z.uuid();
const maxAmount = BigInt(Number.MAX_SAFE_INTEGER);
const invalidBilling = () => new ApiError(409, 'BILLING_DATA_INVALID', 'Không thể đối chiếu số tiền của booking');

// One statement observes room, payment, and completed orders at the same MVCC snapshot.
const query = `
  SELECT b.id AS booking_id, b.status AS booking_status, b.total_price::text AS booked_amount, to_jsonb(b)->'pricing_snapshot' AS pricing,
    p.amount::text AS successful_payment, r.amount::text AS refund_amount,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'service_name', o.service_name, 'quantity', o.quantity,
        'unit_price', o.unit_price::text, 'total_amount', o.total_amount::text
      ) ORDER BY o.created_at, o.id)
      FROM booking.service_orders o
      WHERE o.booking_id = b.id AND o.user_id = b.user_id AND o.status = 'COMPLETED'
    ), '[]'::jsonb) AS items
  FROM booking.bookings b
  LEFT JOIN booking.payments p ON p.booking_id = b.id AND p.user_id = b.user_id AND p.status = 'SUCCEEDED'
  LEFT JOIN booking.refunds r ON r.payment_id = p.id
  WHERE b.id = $1 AND ($2::uuid IS NULL OR b.user_id = $2)
`;

function money(value) {
  if (typeof value !== 'string' || !/^\d{1,19}$/.test(value)) throw invalidBilling();
  const amount = BigInt(value);
  if (amount > maxAmount) throw invalidBilling();
  return amount;
}

function amounts(charged, paid = 0n) {
  if (charged > maxAmount || paid > charged) throw invalidBilling();
  return {
    charged_amount: Number(charged),
    paid_amount: Number(paid),
    due_amount: Number(charged - paid),
  };
}

export function summarizeBookingBilling(row) {
  const booked = money(row.booked_amount);
  const charged = row.booking_status === 'CANCELLED' ? 0n : booked;
  const gross = row.successful_payment === null ? 0n : money(row.successful_payment);
  const refunded = row.refund_amount == null ? 0n : money(row.refund_amount);
  const paid = gross - refunded;
  if ((row.successful_payment !== null && (gross === 0n || gross !== booked))
    || (row.refund_amount != null && (refunded === 0n || refunded !== gross || row.booking_status !== 'CANCELLED'))
    || (gross > 0n && paid !== charged)) throw invalidBilling();
  const reconciliation = refunded > 0n ? {
    original_payment_amount: Number(gross),
    gross_paid_amount: Number(gross),
    refunded_amount: Number(refunded),
    net_paid_amount: Number(paid),
  } : {};

  let pricing = {};
  if (row.pricing != null) {
    const original = money(row.pricing.original_amount), discount = money(row.pricing.discount_amount);
    if (discount <= 0n || original - discount !== booked || money(row.pricing.final_amount) !== booked) {
      throw invalidBilling();
    }
    pricing = { original_room_amount:Number(original), discount_amount:Number(discount), final_room_amount:Number(booked) };
  }

  let serviceCharge = 0n;
  const items = row.items.map(({ id, service_name, quantity, unit_price, total_amount }) => {
    const unit = money(unit_price);
    const total = money(total_amount);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10 || BigInt(quantity) * unit !== total) {
      throw invalidBilling();
    }
    serviceCharge += total;
    return { id, service_name, quantity, unit_price: Number(unit), total_amount: Number(total) };
  });
  return {
    booking_id: row.booking_id,
    currency: 'VND',
    room: {
      booked_amount: Number(booked),
      ...amounts(charged, paid),
      ...reconciliation,
      ...pricing,
      status: charged === 0n ? 'NOT_DUE' : paid > 0n ? 'PAID' : 'UNPAID',
    },
    services: {
      items,
      ...amounts(serviceCharge),
      status: serviceCharge === 0n ? 'NOT_DUE' : 'UNPAID',
    },
    totals: amounts(charged + serviceCharge, paid),
  };
}

export function createBookingBillingController(pool) {
  const read = (staff) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const subject = uuid.safeParse(req.user?.id);
    if (!subject.success) throw new ApiError(401, 'INVALID_TOKEN', 'JWT không có user ID hợp lệ');
    const role = normalizeRole(req.user?.role);
    const permission = staff ? PERMISSIONS.PAYMENTS_READ : PERMISSIONS.BOOKINGS_READ_OWN;
    if (!role || !hasPermission(role, permission)) {
      throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền xem tổng kết chi phí');
    }
    const id = uuid.parse(req.params.id).toLowerCase();
    const { rows: [row] } = await pool.query(query, [id, staff ? null : subject.data.toLowerCase()]).catch((cause) => {
      const error = new ApiError(500, 'INTERNAL_ERROR', 'Không thể đọc tổng kết chi phí');
      error.cause = cause;
      throw error;
    });
    if (!row) throw new ApiError(404, 'BOOKING_NOT_FOUND', 'Không tìm thấy lịch đặt');
    res.json({ data: summarizeBookingBilling(row) });
  };
  return { own: read(false), staff: read(true) };
}
