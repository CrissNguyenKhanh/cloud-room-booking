import { z } from 'zod';
import { hasPermission, normalizeRole, PERMISSIONS } from '../../config/rbac.js';
import { ApiError } from '../../utils/errors.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const ownQuery = z.object({ ...pagination, booking_id: uuid.optional() }).strict();
const staffQuery = z.object({
  ...pagination,
  q: z.string().trim().min(1).max(120).optional(),
  filter: z.enum(['ALL', 'ELIGIBLE', 'ISSUED']).default('ALL'),
}).strict();
const issueInput = z.object({}).strict();
const notFound = () => new ApiError(404, 'INVOICE_NOT_FOUND', 'Không tìm thấy chứng từ');

function actor(req, permission) {
  const id = uuid.safeParse(req.user?.id);
  if (!id.success) throw new ApiError(401, 'INVALID_TOKEN', 'JWT không có user ID hợp lệ');
  const role = normalizeRole(req.user?.role);
  if (!role || !hasPermission(role, permission)) {
    throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền với chứng từ này');
  }
  return id.data;
}

const invoiceJson = (alias) => `(to_jsonb(${alias}) - 'issued_by') || jsonb_build_object('amount', ${alias}.amount::text)`;
const eligible = "p.status = 'SUCCEEDED' AND p.provider = 'MOCK' AND p.currency = 'VND'";

function sendPage(res, rows, page, limit) {
  res.json({ data: rows.slice(0, limit).map(({ data }) => data),
    meta: { page, limit, has_more: rows.length > limit } });
}

export function createInvoiceController(repository) {
  const readDetail = (staff) => async (req, res) => {
    const userId = actor(req, staff ? PERMISSIONS.PAYMENTS_READ : PERMISSIONS.BOOKINGS_READ_OWN);
    const { rows: [data] } = await repository.pool.query(`
      SELECT ${invoiceJson('i')} AS document,
        CASE WHEN related.id IS NOT NULL THEN jsonb_build_object(
          'id', related.id, 'invoice_number', related.invoice_number, 'document_type', related.document_type
        ) END AS related,
        jsonb_build_object('original_amount', original.amount::text,
          'refunded_amount', COALESCE(adjustment.amount, 0)::text,
          'net_collected_amount', (original.amount - COALESCE(adjustment.amount, 0))::text) AS reconciliation
      FROM booking.invoices i
      JOIN booking.payments p ON p.id = i.payment_id
      JOIN booking.invoices original ON original.id = COALESCE(i.reference_id, i.id)
      LEFT JOIN booking.invoices adjustment ON adjustment.reference_id = original.id
      LEFT JOIN booking.invoices related ON related.id =
        CASE WHEN i.reference_id IS NULL THEN adjustment.id ELSE original.id END
      WHERE i.id = $1 AND ($2::uuid IS NULL OR p.user_id = $2)`,
    [uuid.parse(req.params.id), staff ? null : userId]);
    if (!data) throw notFound();
    res.json({ data });
  };

  return {
    ownDetail: readDetail(false),
    staffDetail: readDetail(true),

    ownList: async (req, res) => {
      const userId = actor(req, PERMISSIONS.BOOKINGS_READ_OWN);
      const { booking_id, page, limit } = ownQuery.parse(req.query);
      const { rows } = await repository.pool.query(`
        SELECT ${invoiceJson('i')} AS data
        FROM booking.invoices i JOIN booking.payments p ON p.id = i.payment_id
        WHERE p.user_id = $1 AND ($2::uuid IS NULL OR i.booking_id = $2)
        ORDER BY i.issued_at DESC, i.id DESC LIMIT $3 OFFSET $4`,
      [userId, booking_id ?? null, limit + 1, (page - 1) * limit]);
      sendPage(res, rows, page, limit);
    },

    staffPayments: async (req, res) => {
      actor(req, PERMISSIONS.PAYMENTS_READ);
      const { q, filter, page, limit } = staffQuery.parse(req.query);
      const { rows } = await repository.pool.query(`
        SELECT jsonb_build_object('payment_id', p.id, 'booking_id', b.id, 'booking_code', b.booking_code,
          'check_in_date', b.check_in_date, 'check_out_date', b.check_out_date, 'paid_at', p.paid_at,
          'status', p.status, 'amount', p.amount::text, 'eligible', ${eligible},
          'refunded_amount', COALESCE(r.amount, 0)::text,
          'invoice', CASE WHEN i.id IS NOT NULL THEN ${invoiceJson('i')} END,
          'adjustment', CASE WHEN a.id IS NOT NULL THEN ${invoiceJson('a')} END) AS data
        FROM booking.payments p
        JOIN booking.bookings b ON b.id = p.booking_id AND b.user_id = p.user_id
        LEFT JOIN booking.refunds r ON r.payment_id = p.id
        LEFT JOIN booking.invoices i ON i.payment_id = p.id AND i.document_type = 'ROOM_PAYMENT'
        LEFT JOIN booking.invoices a ON a.reference_id = i.id
        WHERE ($1::text IS NULL OR strpos(lower(b.booking_code), lower($1)) > 0 OR p.id::text = lower($1)
          OR strpos(lower(i.invoice_number), lower($1)) > 0 OR strpos(lower(a.invoice_number), lower($1)) > 0)
          AND ($2 = 'ALL' OR ($2 = 'ELIGIBLE' AND ${eligible} AND i.id IS NULL) OR ($2 = 'ISSUED' AND i.id IS NOT NULL))
        ORDER BY p.created_at DESC, p.id DESC LIMIT $3 OFFSET $4`,
      [q ?? null, filter, limit + 1, (page - 1) * limit]);
      sendPage(res, rows, page, limit);
    },

    issue: async (req, res) => {
      const issuedBy = actor(req, PERMISSIONS.PAYMENTS_MANAGE);
      const paymentId = uuid.parse(req.params.id);
      issueInput.parse(req.body === undefined ? {} : req.body);
      const result = await repository.transaction(async (db) => {
        const { rows: [source] } = await db.query('SELECT booking_id FROM booking.payments WHERE id = $1', [paymentId]);
        if (!source || !await repository.findBooking(db, source.booking_id)) {
          throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy thanh toán');
        }
        await db.query('SELECT id FROM booking.payments WHERE id = $1 FOR UPDATE', [paymentId]);
        const { rows: [previous] } = await db.query(`SELECT ${invoiceJson('i')} AS data
          FROM booking.invoices i WHERE i.payment_id = $1 AND i.document_type = 'ROOM_PAYMENT'`, [paymentId]);
        if (previous) return { data: previous.data, replayed: true };

        const { rows: [issued] } = await db.query(`
          INSERT INTO booking.invoices AS i
            (document_type, payment_id, booking_id, booking_code, check_in_date, check_out_date,
             amount, currency, transaction_at, issued_by)
          SELECT 'ROOM_PAYMENT', p.id, b.id, b.booking_code, b.check_in_date, b.check_out_date,
            p.amount, p.currency, p.paid_at, $2
          FROM booking.payments p JOIN booking.bookings b ON b.id = p.booking_id AND b.user_id = p.user_id
          WHERE p.id = $1 AND ${eligible}
          RETURNING ${invoiceJson('i')} AS data`, [paymentId, issuedBy]);
        if (!issued) {
          throw new ApiError(409, 'INVOICE_PAYMENT_NOT_ELIGIBLE', 'Chỉ phát hành chứng từ cho thanh toán MOCK VND đã thành công');
        }
        return { data: issued.data, replayed: false };
      });
      if (result.replayed) res.set('Idempotency-Replayed', 'true');
      res.status(result.replayed ? 200 : 201).json({ data: result.data });
    },
  };
}
