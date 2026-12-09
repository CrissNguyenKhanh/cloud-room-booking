const fields = `o.id, o.booking_id, o.service_id, o.service_name, o.quantity,
  o.unit_price, o.total_amount, o.currency, o.status, o.created_at`;
const staffFields = `${fields}, b.booking_code, o.user_id, o.version, o.status_changed_at`;
const eligibility = `b.status = 'CONFIRMED'
  AND b.check_out_date > (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
  AND NOT EXISTS (SELECT 1 FROM booking.stays stay WHERE stay.booking_id = b.id AND stay.status = 'CHECKED_OUT')`;
const eventFields = 'order_id, from_status, to_status, from_version, actor_user_id, reason, changed_at';

export class ServiceOrderManagementRepository {
  constructor(pool) { this.pool = pool; }

  async listOwn(userId, { status, page, limit }) {
    return this.paginate(page, limit, [userId, status], `
      SELECT ${fields} FROM booking.service_orders o
      WHERE o.user_id = $1 AND ($2::text IS NULL OR o.status = $2)
    `);
  }

  async listStaff({ status, q, from, to, page, limit }) {
    return this.paginate(page, limit, [status, q, from, to], `
      SELECT ${staffFields} FROM booking.service_orders o JOIN booking.bookings b ON b.id = o.booking_id
      WHERE ($1::text IS NULL OR o.status = $1)
        AND ($2::text IS NULL OR lower(o.id::text) = lower($2) OR strpos(lower(b.booking_code), lower($2)) > 0)
        AND ($3::date IS NULL OR o.created_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
        AND ($4::date IS NULL OR o.created_at < (($4::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
    `);
  }

  async paginate(page, limit, filters, query) {
    const { rows: [result] } = await this.pool.query(`
      WITH filtered AS (${query}), page_rows AS (
        SELECT * FROM filtered ORDER BY created_at DESC, id DESC
        LIMIT $${filters.length + 1} OFFSET $${filters.length + 2}
      )
      SELECT (SELECT count(*)::int FROM filtered) AS total,
        COALESCE((SELECT json_agg(page_rows ORDER BY created_at DESC, id DESC) FROM page_rows), '[]'::json) AS data
    `, [...filters, limit, (page - 1) * limit]);
    return { data: result.data, meta: { page, limit, total: result.total } };
  }

  async detail(id) {
    const { rows } = await this.pool.query(`
      SELECT ${staffFields}, b.status AS booking_status, b.check_in_date, b.check_out_date,
        (${eligibility}) AS booking_eligible,
        COALESCE((SELECT json_agg(events ORDER BY from_version) FROM (
          SELECT ${eventFields} FROM booking.service_order_transitions WHERE order_id = o.id
        ) events), '[]'::json) AS history
      FROM booking.service_orders o JOIN booking.bookings b ON b.id = o.booking_id WHERE o.id = $1
    `, [id]);
    return rows[0] ?? null;
  }

  async bookingId(db, id) {
    const { rows } = await db.query('SELECT booking_id FROM booking.service_orders WHERE id = $1', [id]);
    return rows[0]?.booking_id ?? null;
  }

  async lockBooking(db, id) {
    await db.query('SELECT id FROM booking.bookings WHERE id = $1 FOR UPDATE', [id]);
  }

  async lockOrder(db, id) {
    const { rows } = await db.query(`
      SELECT o.status, o.version FROM booking.service_orders o WHERE o.id = $1 FOR UPDATE
    `, [id]);
    return rows[0] ?? null;
  }

  async replay(db, id, key) {
    const { rows } = await db.query(`
      SELECT ${eventFields} FROM booking.service_order_transitions WHERE order_id = $1 AND idempotency_key = $2
    `, [id, key]);
    return rows[0] ?? null;
  }

  async bookingEligible(db, id) {
    const { rows } = await db.query(`SELECT (${eligibility}) AS eligible FROM booking.bookings b WHERE b.id = $1`, [id]);
    return rows[0]?.eligible === true;
  }

  async transition(db, { id, from, to, version, actor, key, reason }) {
    const { rows } = await db.query(`
      WITH changed AS (
        UPDATE booking.service_orders SET status = $3, version = version + 1, status_changed_at = clock_timestamp()
        WHERE id = $1 AND status = $2 AND version = $4
        RETURNING id, status, status_changed_at
      )
      INSERT INTO booking.service_order_transitions
        (order_id, from_status, to_status, from_version, actor_user_id, idempotency_key, reason, changed_at)
      SELECT id, $2, status, $4, $5, $6, $7, status_changed_at FROM changed
      RETURNING ${eventFields}
    `, [id, from, to, version, actor, key, reason]);
    return rows[0] ?? null;
  }
}
