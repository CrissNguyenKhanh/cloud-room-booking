// services/booking-service/src/repositories/booking-repository.js

// Các cột trả về cho khách (không có request_hash / idempotency_key).
const BOOKING_COLUMNS = `b.id, b.booking_code, b.room_id, r.room_number, r.name AS room_name, r.room_type,
  b.user_id, b.status, b.check_in_date, b.check_out_date, b.nights, b.guests, b.price_per_night, b.total_price,
  b.cancel_reason, b.created_at, b.updated_at, to_jsonb(b)->'pricing_snapshot' AS pricing,
  COALESCE((SELECT p.status FROM booking.payments p WHERE p.booking_id = b.id
    ORDER BY p.created_at DESC, p.id DESC LIMIT 1), 'UNPAID') AS payment_status,
  COALESCE(latest_stay.status, 'NOT_CHECKED_IN') AS stay_status`;
const BOOKING_FROM = `FROM booking.bookings b JOIN booking.rooms r ON r.id = b.room_id
  LEFT JOIN LATERAL (SELECT s.status FROM booking.stays s WHERE s.booking_id = b.id
    ORDER BY s.created_at DESC LIMIT 1) latest_stay ON true`;
const PAYMENT_COLUMNS = `p.id, p.booking_id, p.provider, p.amount, p.currency, p.status,
  p.provider_transaction_id, p.failure_reason, p.created_at, p.updated_at, p.paid_at`;
const showPricing = ({ pricing, ...booking }) => pricing == null ? booking : { ...booking, pricing };
const PAYMENT_DEADLINE = "p.created_at + interval '30 seconds'";

export class BookingRepository {
  constructor(pool) { this.pool = pool; }

  async transaction(work) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  // ---------- Phòng ----------
  async listRooms({ includeInactive = false } = {}) {
    const { rows } = await this.pool.query(`SELECT r.* FROM booking.rooms r
      WHERE ($1::boolean OR r.active = true)
      ORDER BY r.featured DESC, r.room_number`, [includeInactive]);
    return rows;
  }

  async listAmenities() {
    const { rows } = await this.pool.query(`WITH values_by_room AS (
        SELECT DISTINCT r.id AS room_id,
          lower(regexp_replace(btrim(item.value), '\\s+', ' ', 'g')) AS normalized,
          regexp_replace(btrim(item.value), '\\s+', ' ', 'g') AS spelling
        FROM booking.rooms r
        CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(r.equipment, '[]'::jsonb)) item(value)
        WHERE r.active = true AND btrim(item.value) <> ''
      ), counts AS (
        SELECT normalized, count(DISTINCT room_id)::int AS room_count FROM values_by_room GROUP BY normalized
      ), spellings AS (
        SELECT normalized, spelling, count(*) AS uses,
          row_number() OVER (PARTITION BY normalized ORDER BY count(*) DESC, lower(spelling), spelling) AS rank
        FROM values_by_room GROUP BY normalized, spelling
      )
      SELECT spellings.spelling AS name, counts.room_count
      FROM spellings JOIN counts USING (normalized) WHERE spellings.rank = 1
      ORDER BY counts.room_count DESC, lower(spellings.spelling), spellings.spelling`);
    return rows;
  }

  async listWishlist(userId) {
    const { rows } = await this.pool.query(`SELECT r.*, w.created_at AS saved_at
      FROM booking.room_wishlist w JOIN booking.rooms r ON r.id = w.room_id
      WHERE w.user_id = $1 AND r.active = true
      ORDER BY w.created_at DESC, r.room_number`, [userId]);
    return rows;
  }

  async addToWishlist(userId, roomId) {
    const { rows } = await this.pool.query(`INSERT INTO booking.room_wishlist AS wishlist (user_id, room_id)
      SELECT $1, r.id FROM booking.rooms r WHERE r.id = $2 AND r.active = true
      ON CONFLICT (user_id, room_id) DO UPDATE SET created_at = wishlist.created_at
      RETURNING room_id`, [userId, roomId]);
    return rows[0] ?? null;
  }

  async removeFromWishlist(userId, roomId) {
    await this.pool.query('DELETE FROM booking.room_wishlist WHERE user_id = $1 AND room_id = $2', [userId, roomId]);
  }

  async listRecentlyViewed(userId) {
    const { rows } = await this.pool.query(`SELECT r.*, v.viewed_at
      FROM booking.recently_viewed_rooms v JOIN booking.rooms r ON r.id = v.room_id
      WHERE v.user_id = $1 AND r.active = true
      ORDER BY v.viewed_at DESC, r.room_number
      LIMIT 20`, [userId]);
    return rows;
  }

  async recordRecentlyViewed(userId, roomId) {
    return this.transaction(async (db) => {
      const { rows } = await db.query(`INSERT INTO booking.recently_viewed_rooms (user_id, room_id)
        SELECT $1, r.id FROM booking.rooms r WHERE r.id = $2 AND r.active = true
        ON CONFLICT (user_id, room_id) DO UPDATE SET viewed_at = now()
        RETURNING room_id`, [userId, roomId]);
      if (!rows[0]) return null;
      await db.query(`DELETE FROM booking.recently_viewed_rooms
        WHERE user_id = $1 AND room_id NOT IN (
          SELECT room_id FROM booking.recently_viewed_rooms
          WHERE user_id = $1 ORDER BY viewed_at DESC, room_id LIMIT 20
        )`, [userId]);
      return rows[0];
    });
  }

  async getRoom(id, includeInactive = false) {
    const { rows } = await this.pool.query(`SELECT r.* FROM booking.rooms r
      WHERE r.id = $1 AND ($2::boolean OR r.active = true)`, [id, includeInactive]);
    return rows[0] || null;
  }

  async listFutureRoomBookings(roomId, fromDate) {
    const { rows } = await this.pool.query(`SELECT id, booking_code, check_in_date, check_out_date
      FROM booking.bookings WHERE room_id = $1 AND status = 'CONFIRMED' AND check_out_date >= $2
      ORDER BY check_in_date, booking_code`, [roomId, fromDate]);
    return rows;
  }

  // Tìm phòng đang hoạt động. Nếu có check_in/check_out thì loại phòng đã có đơn CONFIRMED chồng khoảng ngày [in, out).
  async searchRooms(filters) {
    const { rows } = await this.pool.query(`SELECT r.*, count(*) OVER()::int AS total_count
      FROM booking.rooms r
      WHERE r.active = true
        AND ($1::int IS NULL OR r.capacity >= $1)
        AND ($2::text IS NULL OR r.room_type = $2)
        AND ($3::int IS NULL OR r.price_per_night >= $3)
        AND ($4::int IS NULL OR r.price_per_night <= $4)
        AND ($5::date IS NULL OR NOT EXISTS (
          SELECT 1 FROM booking.bookings b
          WHERE b.room_id = r.id AND b.status = 'CONFIRMED'
            AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange($5::date, $6::date, '[)')))
        AND ($5::date IS NULL OR NOT EXISTS (
          SELECT 1 FROM booking.maintenance_requests mr WHERE mr.room_id = r.id
            AND mr.status IN ('OPEN', 'IN_PROGRESS') AND mr.block_start_date IS NOT NULL
            AND daterange(mr.block_start_date, COALESCE(mr.block_end_date, 'infinity'::date), '[)')
              && daterange($5::date, $6::date, '[)')))
        AND ($9::text[] IS NULL OR NOT EXISTS (
          SELECT 1 FROM unnest($9::text[]) selected(name)
          WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(COALESCE(r.equipment, '[]'::jsonb)) item(value)
            WHERE lower(regexp_replace(btrim(item.value), '\\s+', ' ', 'g'))
              = lower(regexp_replace(btrim(selected.name), '\\s+', ' ', 'g'))
          )))
      ORDER BY r.featured DESC, r.price_per_night, r.room_number
      LIMIT $7 OFFSET $8`,
    [filters.guests ?? null, filters.roomType ?? null, filters.minPrice ?? null, filters.maxPrice ?? null,
      filters.checkIn ?? null, filters.checkOut ?? null, filters.limit, (filters.page - 1) * filters.limit,
      filters.amenities?.length ? filters.amenities : null]);
    return { rooms: rows.map(({ total_count: _total, ...room }) => room), total: rows[0]?.total_count ?? 0 };
  }

  async listSimilarRooms(room, { checkIn, checkOut, limit }) {
    const { rows } = await this.pool.query(`SELECT candidate.* FROM booking.rooms candidate
      WHERE candidate.active = true AND candidate.id <> $1
        AND ($4::date IS NULL OR NOT EXISTS (
          SELECT 1 FROM booking.bookings b WHERE b.room_id = candidate.id AND b.status = 'CONFIRMED'
            AND daterange(b.check_in_date,b.check_out_date,'[)') && daterange($4::date,$5::date,'[)')))
        AND ($4::date IS NULL OR NOT EXISTS (
          SELECT 1 FROM booking.maintenance_requests mr WHERE mr.room_id = candidate.id
            AND mr.status IN ('OPEN','IN_PROGRESS') AND mr.block_start_date IS NOT NULL
            AND daterange(mr.block_start_date,COALESCE(mr.block_end_date,'infinity'::date),'[)') && daterange($4::date,$5::date,'[)')))
      ORDER BY (candidate.room_type = $2) DESC, abs(candidate.price_per_night - $3), abs(candidate.capacity - $6), candidate.room_number
      LIMIT $7`, [room.id, room.room_type, room.price_per_night, checkIn ?? null, checkOut ?? null, room.capacity, limit]);
    return rows;
  }

  async isRoomAvailable(roomId, checkIn, checkOut) {
    const { rows } = await this.pool.query(`SELECT NOT EXISTS (
      SELECT 1 FROM booking.bookings b WHERE b.room_id = $1 AND b.status = 'CONFIRMED'
        AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange($2::date, $3::date, '[)')
      UNION ALL
      SELECT 1 FROM booking.maintenance_requests mr WHERE mr.room_id = $1
        AND mr.status IN ('OPEN', 'IN_PROGRESS') AND mr.block_start_date IS NOT NULL
        AND daterange(mr.block_start_date, COALESCE(mr.block_end_date, 'infinity'::date), '[)')
          && daterange($2::date, $3::date, '[)')) AS available`,
    [roomId, checkIn, checkOut]);
    return rows[0].available;
  }

  // Các khoảng đã đặt (CONFIRMED) của một phòng chồng lên cửa sổ [from, to).
  async listBookedRanges(roomId, from, to) {
    const { rows } = await this.pool.query(`SELECT b.check_in_date, b.check_out_date
      FROM booking.bookings b WHERE b.room_id = $1 AND b.status = 'CONFIRMED'
        AND daterange(b.check_in_date, b.check_out_date, '[)') && daterange($2::date, $3::date, '[)')
      UNION ALL
      SELECT mr.block_start_date AS check_in_date, COALESCE(mr.block_end_date, 'infinity'::date) AS check_out_date
      FROM booking.maintenance_requests mr WHERE mr.room_id = $1 AND mr.status IN ('OPEN', 'IN_PROGRESS')
        AND mr.block_start_date IS NOT NULL
        AND daterange(mr.block_start_date, COALESCE(mr.block_end_date, 'infinity'::date), '[)')
          && daterange($2::date, $3::date, '[)')
      ORDER BY check_in_date`, [roomId, from, to]);
    return rows;
  }
  async findActiveRoom(db, id, lock = 'update') {
    const clause = lock === 'update' ? 'FOR UPDATE' : (lock === 'share' || lock === true ? 'FOR SHARE' : '');
    const { rows } = await db.query(`SELECT id, room_number, name, capacity, price_per_night
      FROM booking.rooms WHERE id = $1 AND active = true ${clause}`, [id]);
    return rows[0] || null;
  }

  async hasMaintenanceConflict(db, roomId, checkInDate, checkOutDate) {
    const { rows } = await db.query(`SELECT EXISTS (SELECT 1 FROM booking.maintenance_requests mr
      WHERE mr.room_id = $1 AND mr.status IN ('OPEN', 'IN_PROGRESS') AND mr.block_start_date IS NOT NULL
        AND daterange(mr.block_start_date, COALESCE(mr.block_end_date, 'infinity'::date), '[)')
          && daterange($2::date, $3::date, '[)')) AS blocked`, [roomId, checkInDate, checkOutDate]);
    return rows[0].blocked;
  }

  // ---------- Đặt phòng ----------
  async findIdempotent(db, userId, key, lock = false) {
    // Serialize even an absent row so a retry sees committed pricing before checking quota.
    if (lock) await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`booking:${userId.toLowerCase()}:${key}`]);
    const { rows } = await db.query(`SELECT ${BOOKING_COLUMNS}, b.request_hash ${BOOKING_FROM}
      WHERE b.user_id = $1 AND b.idempotency_key = $2 ${lock ? 'FOR UPDATE OF b' : ''}`, [userId, key]);
    return rows[0] ? showPricing(rows[0]) : null;
  }

  async insertBooking(db, data) {
    const { rows } = await db.query(`INSERT INTO booking.bookings
      (room_id, user_id, status, idempotency_key, request_hash, booking_code,
       check_in_date, check_out_date, guests, nights, price_per_night, total_price, promotion_id, voucher_id, pricing_snapshot)
      VALUES ($1, $2, 'CONFIRMED', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [data.roomId, data.userId, data.idempotencyKey, data.requestHash, data.bookingCode,
      data.checkInDate, data.checkOutDate, data.guests, data.nights, data.pricePerNight, data.totalPrice,
      data.pricing?.promotion_id ?? null,data.pricing?.voucher_id ?? null,data.pricing ?? null]);
    return this.getBookingView(db, rows[0].id);
  }

  async getRoomReadiness(db, roomId) {
    const { rows } = await db.query(`SELECT COALESCE(housekeeping_status, 'CLEAN') AS housekeeping_status,
      COALESCE(maintenance_status, 'NONE') AS maintenance_status
      FROM booking.room_operation_statuses WHERE room_id = $1 FOR UPDATE`, [roomId]);
    return rows[0] || { housekeeping_status: 'CLEAN', maintenance_status: 'NONE' };
  }

  async hasActiveStay(db, roomId) {
    const { rows } = await db.query(
      `SELECT EXISTS (SELECT 1 FROM booking.stays WHERE room_id = $1 AND status = 'CHECKED_IN') AS occupied`,
      [roomId],
    );
    return Boolean(rows[0]?.occupied);
  }

  async createWalkInStay(db, bookingId, roomId, userId, notes) {
    const { rows } = await db.query(`INSERT INTO booking.stays
      (booking_id, room_id, status, checked_in_at, checked_in_by, notes)
      VALUES ($1, $2, 'CHECKED_IN', now(), $3, $4) RETURNING *`, [bookingId, roomId, userId, notes ?? '']);
    return rows[0];
  }

  async findStayForBooking(db, bookingId) {
    const { rows } = await db.query(`SELECT * FROM booking.stays WHERE booking_id = $1
      ORDER BY created_at DESC LIMIT 1`, [bookingId]);
    return rows[0] || null;
  }

  async writeOperationLog(db, { actorId, actorRole, action, entityType, entityId, roomId, summary, metadata = {} }) {
    await db.query(`INSERT INTO booking.operation_logs
      (actor_id, actor_role, action, entity_type, entity_id, room_id, summary, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [actorId, actorRole, action, entityType, String(entityId), roomId ?? null, summary, JSON.stringify(metadata)]);
  }

  async createStayRequest({ bookingId, user, category, title, notes }) {
    return this.transaction(async (db) => {
      const { rows: bookings } = await db.query('SELECT id, user_id, room_id FROM booking.bookings WHERE id = $1 FOR UPDATE', [bookingId]);
      const booking = bookings[0];
      if (!booking) return { outcome: 'BOOKING_NOT_FOUND' };
      if (booking.user_id !== user.id) return { outcome: 'FORBIDDEN' };
      const { rows: stays } = await db.query(`SELECT id FROM booking.stays WHERE booking_id = $1 AND status = 'CHECKED_IN'
        ORDER BY checked_in_at DESC LIMIT 1 FOR UPDATE`, [bookingId]);
      if (!stays[0]) return { outcome: 'NO_ACTIVE_STAY' };
      const { rows } = await db.query(`INSERT INTO booking.stay_requests
        (stay_id, booking_id, room_id, user_id, category, title, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [stays[0].id, bookingId, booking.room_id, user.id, category, title, notes ?? '']);
      await this.writeOperationLog(db, { actorId: user.id, actorRole: user.role, action: 'STAY_REQUEST_CREATED',
        entityType: 'STAY_REQUEST', entityId: rows[0].id, roomId: booking.room_id,
        summary: 'Guest stay request created', metadata: { category } });
      return { outcome: 'OK', request: rows[0] };
    });
  }

  async listMyStayRequests(bookingId, userId) {
    const { rows } = await this.pool.query(`SELECT id, stay_id, booking_id, room_id, category, title, notes,
      status, handled_at, created_at, updated_at FROM booking.stay_requests
      WHERE booking_id = $1 AND user_id = $2 ORDER BY created_at DESC`, [bookingId, userId]);
    return rows;
  }

  async getBookingView(db, id) {
    const { rows } = await db.query(`SELECT ${BOOKING_COLUMNS} ${BOOKING_FROM} WHERE b.id = $1`, [id]);
    return rows[0] ? showPricing(rows[0]) : null;
  }

  async listMine(userId, { status, when, today, page, limit }) {
    // when = upcoming: sắp tới xếp tăng dần theo ngày nhận; còn lại xếp mới nhất trước.
    const { rows } = await this.pool.query(`SELECT ${BOOKING_COLUMNS}, count(*) OVER()::int AS total_count ${BOOKING_FROM}
      WHERE b.user_id = $1
        AND ($2::text IS NULL OR b.status = $2)
        AND ($3::text IS NULL
          OR ($3 = 'upcoming' AND b.check_out_date >= $4::date)
          OR ($3 = 'past' AND b.check_out_date < $4::date))
      ORDER BY (CASE WHEN $3::text = 'upcoming' THEN b.check_in_date END) ASC, b.check_in_date DESC, b.created_at DESC
      LIMIT $5 OFFSET $6`,
    [userId, status ?? null, when ?? null, today, limit, (page - 1) * limit]);
    return { bookings: rows.map(({ total_count: _total, ...booking }) => showPricing(booking)), total: rows[0]?.total_count ?? 0 };
  }

  async findBooking(db, id) {
    const { rows } = await db.query('SELECT * FROM booking.bookings WHERE id = $1 FOR UPDATE', [id]);
    return rows[0] || null;
  }

  async markCancelled(db, id, reason) {
    await db.query(`UPDATE booking.bookings SET status = 'CANCELLED', cancel_reason = $2,
      updated_at = now() WHERE id = $1`, [id, reason]);
    return this.getBookingView(db, id);
  }

  async rescheduleBooking(db, id, { checkInDate, checkOutDate, nights, totalPrice }) {
    await db.query(`UPDATE booking.bookings SET check_in_date = $2, check_out_date = $3,
      nights = $4, total_price = $5, updated_at = now() WHERE id = $1`,
    [id, checkInDate, checkOutDate, nights, totalPrice]);
    return this.getBookingView(db, id);
  }

  async listBookings({ status, roomId, userId, page, limit }) {
    const { rows } = await this.pool.query(`SELECT ${BOOKING_COLUMNS}, count(*) OVER()::int AS total_count ${BOOKING_FROM}
      WHERE ($1::text IS NULL OR b.status = $1) AND ($2::uuid IS NULL OR b.room_id = $2)
        AND ($3::uuid IS NULL OR b.user_id = $3)
      ORDER BY b.created_at DESC LIMIT $4 OFFSET $5`,
    [status ?? null, roomId ?? null, userId ?? null, limit, (page - 1) * limit]);
    return { bookings: rows.map(({ total_count: _total, ...booking }) => showPricing(booking)), total: rows[0]?.total_count ?? 0 };
  }

  // ---------- Thanh toán ----------
  async findBookingForPayment(db, id) {
    const { rows } = await db.query(`SELECT id, booking_code, user_id, status, total_price
      FROM booking.bookings WHERE id = $1 FOR UPDATE`, [id]);
    return rows[0] || null;
  }
  async findPaymentByIdempotency(db, userId, key) {
    const { rows } = await db.query(`SELECT ${PAYMENT_COLUMNS} FROM booking.payments p
      WHERE p.user_id = $1 AND p.idempotency_key = $2`, [userId, key]);
    return rows[0] || null;
  }
  async findActivePayment(db, bookingId, lock = false) {
    const { rows } = await db.query(`SELECT ${PAYMENT_COLUMNS} FROM booking.payments p
      WHERE p.booking_id = $1 AND p.status IN ('PENDING', 'SUCCEEDED')
      ORDER BY p.created_at DESC LIMIT 1 ${lock ? 'FOR UPDATE' : ''}`, [bookingId]);
    return rows[0] || null;
  }
  async insertPendingPayment(db, data) {
    const { rows } = await db.query(`WITH started AS (SELECT clock_timestamp() AS at)
      INSERT INTO booking.payments
      (booking_id, user_id, provider, amount, currency, status, idempotency_key, created_at, updated_at)
      SELECT $1, $2, $3, $4, $5, 'PENDING', $6, at, at FROM started RETURNING id`,
    [data.bookingId, data.userId, data.provider, data.amount, data.currency, data.idempotencyKey]);
    return this.getPayment(db, rows[0].id);
  }
  async getPayment(db, id, lock = false) {
    const { rows } = await db.query(`SELECT ${PAYMENT_COLUMNS} FROM booking.payments p
      WHERE p.id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
    return rows[0] || null;
  }
  async markPaymentSucceeded(db, id, transactionId) {
    const { rows } = await db.query(`WITH decision AS (SELECT clock_timestamp() AS at)
      UPDATE booking.payments p SET status = 'SUCCEEDED',
      provider_transaction_id = $2, failure_reason = NULL, paid_at = decision.at, updated_at = decision.at
      FROM decision WHERE p.id = $1 AND p.status = 'PENDING' AND p.provider = 'MOCK'
      AND decision.at < ${PAYMENT_DEADLINE} RETURNING ${PAYMENT_COLUMNS}`, [id, transactionId]);
    return rows[0] || null;
  }
  async markPaymentFailed(db, id, reason) {
    const { rows } = await db.query(`UPDATE booking.payments p SET status = 'FAILED',
      provider_transaction_id = NULL, failure_reason = $2, paid_at = NULL, updated_at = clock_timestamp()
      WHERE p.id = $1 AND p.status = 'PENDING' RETURNING ${PAYMENT_COLUMNS}`, [id, reason]);
    return rows[0] || this.getPayment(db, id);
  }
  async expirePendingPayment(db, id, reason) {
    const { rows } = await db.query(`WITH decision AS (SELECT clock_timestamp() AS at)
      UPDATE booking.payments p SET status = 'FAILED', failure_reason = $2, updated_at = decision.at
      FROM decision WHERE p.id = $1 AND p.status = 'PENDING' AND p.provider = 'MOCK'
      AND decision.at >= ${PAYMENT_DEADLINE} RETURNING ${PAYMENT_COLUMNS}`, [id, reason]);
    return rows[0] || null;
  }
  async hasPaymentAttempts(db, bookingId) {
    const { rows } = await db.query('SELECT EXISTS (SELECT 1 FROM booking.payments WHERE booking_id = $1) AS attempted',
      [bookingId]);
    return rows[0].attempted;
  }
  async getLatestPayment(db, bookingId) {
    const { rows } = await db.query(`SELECT ${PAYMENT_COLUMNS} FROM booking.payments p
      WHERE p.booking_id = $1 ORDER BY p.created_at DESC, p.id DESC LIMIT 1`, [bookingId]);
    return rows[0] || null;
  }
  async hasSuccessfulPayment(db, bookingId) {
    const { rows } = await db.query(`SELECT EXISTS (
      SELECT 1 FROM booking.payments p WHERE p.booking_id = $1 AND p.status = 'SUCCEEDED'
    ) AS paid`, [bookingId]);
    return rows[0].paid;
  }

  // ---------- Admin: quản lý phòng ----------
  async createRoom(data) {
    const { rows } = await this.pool.query(`INSERT INTO booking.rooms
      (room_number, name, room_type, price_per_night, capacity, size_sqm, bed_type, view_label, floor,
       featured, equipment, description, palette, active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
    [data.room_number, data.name, data.room_type, data.price_per_night, data.capacity, data.size_sqm ?? null,
      data.bed_type, data.view_label, data.floor ?? null, data.featured, JSON.stringify(data.equipment),
      data.description, JSON.stringify(data.palette), data.active]);
    return rows[0];
  }

  async updateRoom(id, data) {
    const json = (value) => (value === undefined ? null : JSON.stringify(value));
    const { rows } = await this.pool.query(`UPDATE booking.rooms SET
      room_number = COALESCE($2, room_number), name = COALESCE($3, name), room_type = COALESCE($4, room_type),
      price_per_night = COALESCE($5, price_per_night), capacity = COALESCE($6, capacity),
      size_sqm = COALESCE($7, size_sqm), bed_type = COALESCE($8, bed_type), view_label = COALESCE($9, view_label),
      floor = COALESCE($10, floor), featured = COALESCE($11, featured), equipment = COALESCE($12::jsonb, equipment),
      description = COALESCE($13, description), palette = COALESCE($14::jsonb, palette),
      active = COALESCE($15, active), updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, data.room_number ?? null, data.name ?? null, data.room_type ?? null, data.price_per_night ?? null,
      data.capacity ?? null, data.size_sqm ?? null, data.bed_type ?? null, data.view_label ?? null,
      data.floor ?? null, data.featured ?? null, json(data.equipment), data.description ?? null,
      json(data.palette), data.active ?? null]);
    return rows[0] || null;
  }

  // ---------- Outbox ----------
  async insertOutbox(db, { eventType, aggregateId, userId, payload }) {
    const { rows } = await db.query(`INSERT INTO booking.outbox_events (event_type, aggregate_id, user_id, payload)
      VALUES ($1, $2, $3, $4) RETURNING *`, [eventType, aggregateId, userId, payload]);
    return rows[0];
  }

  async getOutbox(id) {
    const { rows } = await this.pool.query('SELECT * FROM booking.outbox_events WHERE event_id = $1', [id]);
    return rows[0] || null;
  }

  async listOutbox() {
    const { rows } = await this.pool.query('SELECT * FROM booking.outbox_events ORDER BY created_at DESC LIMIT 200');
    return rows;
  }

  async listDueOutbox(limit) {
    const { rows } = await this.pool.query(`SELECT * FROM booking.outbox_events WHERE status = 'PENDING'
      AND next_retry_at <= now() ORDER BY created_at LIMIT $1`, [limit]);
    return rows;
  }

  async markOutboxSent(id) {
    await this.pool.query(`UPDATE booking.outbox_events SET status = 'SENT', last_error = NULL, updated_at = now() WHERE event_id = $1`, [id]);
  }

  async markOutboxFailure(id, { attempts, status, nextRetryAt, error }) {
    await this.pool.query(`UPDATE booking.outbox_events SET attempts = $2, status = $3,
      next_retry_at = $4, last_error = $5, updated_at = now() WHERE event_id = $1`,
    [id, attempts, status, nextRetryAt, String(error).slice(0, 500)]);
  }

  // ---------- Room media ----------
  // Writers lock the room row so ordering and the single-cover invariant are
  // serialized for concurrent changes to the same room.
  async listMedia(roomId) {
    const { rows } = await this.pool.query(`SELECT * FROM booking.room_media WHERE room_id = $1
      ORDER BY is_cover DESC, sort_order, created_at`, [roomId]);
    return rows;
  }

  async getMedia(roomId, mediaId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM booking.room_media WHERE id = $1 AND room_id = $2',
      [mediaId, roomId],
    );
    return rows[0] || null;
  }

  async addMedia(roomId, data, maxPerRoom) {
    return this.transaction(async (db) => {
      const room = await db.query(
        'SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE',
        [roomId],
      );
      if (!room.rowCount) return { outcome: 'ROOM_NOT_FOUND' };

      const { rows: [stats] } = await db.query(`SELECT count(*)::int AS total,
        COALESCE(max(sort_order), 0) AS max_order,
        COALESCE(bool_or(is_cover), false) AS has_cover
        FROM booking.room_media WHERE room_id = $1`, [roomId]);
      if (stats.total >= maxPerRoom) return { outcome: 'LIMIT_REACHED' };

      const { rows } = await db.query(`INSERT INTO booking.room_media
        (room_id, media_type, url, thumbnail_url, public_id, format, bytes, width,
         height, duration_seconds, alt_text, sort_order, is_cover)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *`, [
        roomId,
        data.media_type,
        data.url,
        data.thumbnail_url ?? null,
        data.public_id,
        data.format ?? null,
        data.bytes ?? null,
        data.width ?? null,
        data.height ?? null,
        data.duration_seconds ?? null,
        data.alt_text ?? '',
        stats.max_order + 1,
        data.media_type === 'image' && !stats.has_cover,
      ]);
      return { outcome: 'OK', media: rows[0] };
    });
  }

  async updateMedia(roomId, mediaId, data) {
    return this.transaction(async (db) => {
      const room = await db.query(
        'SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE',
        [roomId],
      );
      if (!room.rowCount) return { outcome: 'ROOM_NOT_FOUND' };

      const { rows: [current] } = await db.query(
        'SELECT * FROM booking.room_media WHERE id = $1 AND room_id = $2 FOR UPDATE',
        [mediaId, roomId],
      );
      if (!current) return { outcome: 'MEDIA_NOT_FOUND' };
      if (data.is_cover === true) {
        if (current.media_type !== 'image') return { outcome: 'NOT_IMAGE' };
        await db.query(`UPDATE booking.room_media SET is_cover = false, updated_at = now()
          WHERE room_id = $1 AND is_cover AND id <> $2`, [roomId, mediaId]);
      }

      const { rows } = await db.query(`UPDATE booking.room_media
        SET alt_text = COALESCE($3, alt_text), sort_order = COALESCE($4, sort_order),
          is_cover = COALESCE($5, is_cover), updated_at = now()
        WHERE id = $1 AND room_id = $2 RETURNING *`, [
        mediaId,
        roomId,
        data.alt_text ?? null,
        data.sort_order ?? null,
        data.is_cover ?? null,
      ]);
      return { outcome: 'OK', media: rows[0] };
    });
  }

  async replaceMediaFile(roomId, mediaId, data) {
    return this.transaction(async (db) => {
      const room = await db.query(
        'SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE',
        [roomId],
      );
      if (!room.rowCount) return { outcome: 'ROOM_NOT_FOUND' };

      const { rows: [current] } = await db.query(
        'SELECT * FROM booking.room_media WHERE id = $1 AND room_id = $2 FOR UPDATE',
        [mediaId, roomId],
      );
      if (!current) return { outcome: 'MEDIA_NOT_FOUND' };

      const { rows } = await db.query(`UPDATE booking.room_media
        SET media_type = $3, url = $4, thumbnail_url = $5, public_id = $6,
          format = $7, bytes = $8, width = $9, height = $10,
          duration_seconds = $11, alt_text = COALESCE($12, alt_text),
          is_cover = CASE WHEN $3 = 'video' THEN false ELSE is_cover END,
          updated_at = now()
        WHERE id = $1 AND room_id = $2 RETURNING *`, [
        mediaId,
        roomId,
        data.media_type,
        data.url,
        data.thumbnail_url ?? null,
        data.public_id,
        data.format ?? null,
        data.bytes ?? null,
        data.width ?? null,
        data.height ?? null,
        data.duration_seconds ?? null,
        data.alt_text ?? null,
      ]);
      let updated = rows[0];

      if (current.is_cover && data.media_type === 'video') {
        await db.query(`UPDATE booking.room_media SET is_cover = true, updated_at = now()
          WHERE id = (SELECT id FROM booking.room_media
            WHERE room_id = $1 AND media_type = 'image'
            ORDER BY sort_order, created_at LIMIT 1)`, [roomId]);
      } else if (data.media_type === 'image') {
        const { rows: coverRows } = await db.query(`UPDATE booking.room_media
          SET is_cover = true, updated_at = now()
          WHERE id = $2 AND NOT EXISTS (
            SELECT 1 FROM booking.room_media WHERE room_id = $1 AND is_cover
          ) RETURNING *`, [roomId, mediaId]);
        if (coverRows[0]) updated = coverRows[0];
      }

      return { outcome: 'OK', media: updated, previous: current };
    });
  }

  async deleteMedia(roomId, mediaId) {
    return this.transaction(async (db) => {
      const room = await db.query(
        'SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE',
        [roomId],
      );
      if (!room.rowCount) return { outcome: 'ROOM_NOT_FOUND' };

      const { rows: [deleted] } = await db.query(
        'DELETE FROM booking.room_media WHERE id = $1 AND room_id = $2 RETURNING *',
        [mediaId, roomId],
      );
      if (!deleted) return { outcome: 'MEDIA_NOT_FOUND' };
      if (deleted.is_cover) {
        await db.query(`UPDATE booking.room_media SET is_cover = true, updated_at = now()
          WHERE id = (SELECT id FROM booking.room_media
            WHERE room_id = $1 AND media_type = 'image'
            ORDER BY sort_order, created_at LIMIT 1)`, [roomId]);
      }
      return { outcome: 'OK', media: deleted };
    });
  }
}
