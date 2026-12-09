const orderFields = 'id, booking_id, service_id, service_name, quantity, unit_price, total_amount, currency, status, created_at';

export class ServiceOrderRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async findByKey(db, userId, key) {
    const { rows } = await db.query(`
      SELECT ${orderFields} FROM booking.service_orders WHERE user_id = $1 AND idempotency_key = $2
    `, [userId, key]);
    return rows[0] ?? null;
  }

  async findOwned(id, userId) {
    const { rows } = await this.pool.query(`
      SELECT ${orderFields} FROM booking.service_orders WHERE id = $1 AND user_id = $2
    `, [id, userId]);
    return rows[0] ?? null;
  }

  async lockOwnedBooking(db, id, userId) {
    const { rows } = await db.query(`
      SELECT b.status, EXISTS (SELECT 1 FROM booking.stays s WHERE s.booking_id = b.id AND s.status = 'CHECKED_OUT') AS checked_out
      FROM booking.bookings b WHERE b.id = $1 AND b.user_id = $2 FOR UPDATE OF b
    `, [id, userId]);
    return rows[0] ?? null;
  }

  async lockService(db, id) {
    const { rows } = await db.query(`
      SELECT status FROM booking.hotel_services WHERE id = $1 FOR SHARE
    `, [id]);
    return rows[0] ?? null;
  }

  async insert(db, userId, key, { booking_id, service_id, quantity }) {
    const { rows } = await db.query(`
      INSERT INTO booking.service_orders
        (booking_id, service_id, user_id, service_name, quantity, unit_price, currency, idempotency_key)
      SELECT b.id, s.id, b.user_id, s.name, $4, s.price, s.currency, $5
      FROM booking.bookings b
      JOIN booking.hotel_services s ON s.id = $2
      WHERE b.id = $1 AND b.user_id = $3 AND b.status = 'CONFIRMED' AND s.status = 'AVAILABLE'
        AND b.check_out_date > (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        AND NOT EXISTS (SELECT 1 FROM booking.stays stay WHERE stay.booking_id = b.id AND stay.status = 'CHECKED_OUT')
      ON CONFLICT (user_id, idempotency_key) DO NOTHING
      RETURNING ${orderFields}
    `, [booking_id, service_id, userId, quantity, key]);
    return rows[0] ?? null;
  }
}
