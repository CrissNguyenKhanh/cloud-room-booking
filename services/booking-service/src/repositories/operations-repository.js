import { addDays } from '../utils/stay.js';

export class OperationsRepository {
  constructor(pool) { this.pool = pool; }

  async getReceptionOverview(date) {
    const { rows } = await this.pool.query(`
      SELECT
        (SELECT count(*)::int FROM booking.bookings b WHERE b.status = 'CONFIRMED' AND b.check_in_date = $1::date
          AND NOT EXISTS (SELECT 1 FROM booking.stays s WHERE s.booking_id = b.id AND s.status = 'CHECKED_IN')) AS arrivals_count,
        (SELECT count(*)::int FROM booking.stays s JOIN booking.bookings b ON b.id = s.booking_id
          WHERE s.status = 'CHECKED_IN' AND b.check_out_date <= $1::date) AS departures_count,
        (SELECT count(*)::int FROM booking.bookings b WHERE b.status = 'CONFIRMED' AND b.check_in_date >= $1::date) AS pending_count,
        (SELECT count(*)::int FROM booking.stays WHERE status = 'CHECKED_IN') AS in_house_count`, [date]);
    const counts = rows[0];
    const [arrivals, departures, pendingBookings] = await Promise.all([
      this.pool.query(`SELECT b.id, b.booking_code, r.room_number, r.name AS room_name, b.check_in_date, b.check_out_date, b.guests
        FROM booking.bookings b JOIN booking.rooms r ON r.id = b.room_id
        WHERE b.status = 'CONFIRMED' AND b.check_in_date = $1::date
          AND NOT EXISTS (SELECT 1 FROM booking.stays s WHERE s.booking_id = b.id AND s.status = 'CHECKED_IN')
        ORDER BY b.check_in_date, r.room_number`, [date]),
      this.pool.query(`SELECT s.id AS stay_id, b.id AS booking_id, b.booking_code, r.room_number, r.name AS room_name,
        b.check_in_date, b.check_out_date FROM booking.stays s JOIN booking.bookings b ON b.id = s.booking_id
        JOIN booking.rooms r ON r.id = s.room_id WHERE s.status = 'CHECKED_IN' AND b.check_out_date <= $1::date
        ORDER BY b.check_out_date, r.room_number`, [date]),
      this.pool.query(`SELECT b.id, b.booking_code, r.room_number, r.name AS room_name, b.check_in_date, b.check_out_date
        FROM booking.bookings b JOIN booking.rooms r ON r.id = b.room_id WHERE b.status = 'CONFIRMED'
          AND b.check_in_date >= $1::date ORDER BY b.check_in_date, r.room_number LIMIT 50`, [date])
    ]);
    return { date, arrivalsToday: arrivals.rows, departuresToday: departures.rows,
      pendingBookings: pendingBookings.rows, inHouseCount: counts.in_house_count,
      arrivalCount: counts.arrivals_count, departureCount: counts.departures_count,
      pendingBookingCount: counts.pending_count };
  }

  async getOperationRooms({ date, floor, housekeepingStatus, maintenanceStatus, occupancyStatus }) {
    const [roomResult, floorResult] = await Promise.all([
      this.pool.query(`SELECT r.id, r.room_number, r.name, r.room_type, r.floor, r.capacity,
        CASE WHEN r.active THEN 'ACTIVE' ELSE 'INACTIVE' END AS status,
        COALESCE(ros.housekeeping_status, 'CLEAN') AS housekeeping_status,
        COALESCE(ros.maintenance_status, 'NONE') AS maintenance_status,
        CASE WHEN active_stay.id IS NOT NULL THEN 'OCCUPIED'
          WHEN arrival.id IS NOT NULL THEN 'ARRIVING_TODAY' ELSE 'VACANT' END AS occupancy_status,
        arrival.booking_code
        FROM booking.rooms r
        LEFT JOIN booking.room_operation_statuses ros ON ros.room_id = r.id
        LEFT JOIN LATERAL (
          SELECT s.id FROM booking.stays s WHERE s.room_id = r.id AND s.status = 'CHECKED_IN' LIMIT 1
        ) active_stay ON true
        LEFT JOIN LATERAL (
          SELECT b.id, b.booking_code FROM booking.bookings b
          WHERE b.room_id = r.id AND b.status = 'CONFIRMED' AND b.check_in_date = $1::date
            AND active_stay.id IS NULL
            AND NOT EXISTS (SELECT 1 FROM booking.stays s WHERE s.booking_id = b.id AND s.status = 'CHECKED_IN')
          ORDER BY b.created_at LIMIT 1
        ) arrival ON true
        WHERE ($2::int IS NULL OR r.floor = $2)
          AND ($3::text IS NULL OR COALESCE(ros.housekeeping_status, 'CLEAN') = $3)
          AND ($4::text IS NULL OR COALESCE(ros.maintenance_status, 'NONE') = $4)
          AND ($5::text IS NULL OR (CASE WHEN active_stay.id IS NOT NULL THEN 'OCCUPIED'
            WHEN arrival.id IS NOT NULL THEN 'ARRIVING_TODAY' ELSE 'VACANT' END) = $5)
        ORDER BY r.floor NULLS LAST, r.room_number`,
      [date, floor ?? null, housekeepingStatus ?? null, maintenanceStatus ?? null, occupancyStatus ?? null]),
      this.pool.query('SELECT DISTINCT floor FROM booking.rooms WHERE floor IS NOT NULL ORDER BY floor')
    ]);
    const rooms = roomResult.rows;
    const summary = { totalRooms: rooms.length, byOccupancy: {}, byHousekeepingStatus: {}, byMaintenanceStatus: {} };
    for (const room of rooms) {
      summary.byOccupancy[room.occupancy_status] = (summary.byOccupancy[room.occupancy_status] ?? 0) + 1;
      summary.byHousekeepingStatus[room.housekeeping_status] = (summary.byHousekeepingStatus[room.housekeeping_status] ?? 0) + 1;
      summary.byMaintenanceStatus[room.maintenance_status] = (summary.byMaintenanceStatus[room.maintenance_status] ?? 0) + 1;
    }
    return { rooms, floors: floorResult.rows.map(({ floor: value }) => value), summary };
  }

  async getOperationsCalendar({ startDate, endDate, floor, roomType }) {
    const [roomResult, bookingResult, floorResult, roomTypeResult] = await Promise.all([
      this.pool.query(`SELECT id, room_number, name, room_type, floor, capacity
        FROM booking.rooms WHERE ($1::int IS NULL OR floor = $1)
          AND ($2::text IS NULL OR room_type = $2) ORDER BY floor NULLS LAST, room_number`,
      [floor ?? null, roomType ?? null]),
      this.pool.query(`SELECT b.id AS booking_id, b.booking_code, b.room_id, r.room_number, r.name AS room_name,
        b.check_in_date, b.check_out_date, b.guests, COALESCE(s.status, 'NOT_CHECKED_IN') AS stay_status
        FROM booking.bookings b JOIN booking.rooms r ON r.id = b.room_id
        LEFT JOIN LATERAL (SELECT st.status FROM booking.stays st WHERE st.booking_id = b.id
          ORDER BY st.created_at DESC LIMIT 1) s ON true
        WHERE b.status = 'CONFIRMED' AND b.check_in_date < $2::date AND b.check_out_date > $1::date
          AND ($3::int IS NULL OR r.floor = $3) AND ($4::text IS NULL OR r.room_type = $4)
        ORDER BY r.floor NULLS LAST, r.room_number, b.check_in_date`,
      [startDate, endDate, floor ?? null, roomType ?? null]),
      this.pool.query('SELECT DISTINCT floor FROM booking.rooms WHERE floor IS NOT NULL ORDER BY floor'),
      this.pool.query('SELECT DISTINCT room_type FROM booking.rooms WHERE room_type IS NOT NULL ORDER BY room_type')
    ]);
    const bookingsByRoom = new Map();
    for (const booking of bookingResult.rows) {
      const items = bookingsByRoom.get(booking.room_id) ?? [];
      items.push(booking);
      bookingsByRoom.set(booking.room_id, items);
    }
    return { startDate, endDate, floors: floorResult.rows.map(({ floor: value }) => value),
      roomTypes: roomTypeResult.rows.map(({ room_type: value }) => value), rooms: roomResult.rows.map((room) => ({
      ...room, bookings: bookingsByRoom.get(room.id) ?? []
    })) };
  }

  async getOperationsArrivals({ date, search, status }) {
    const { rows } = await this.pool.query(`SELECT b.id AS booking_id, b.booking_code, b.room_id, r.room_number,
      r.name AS room_name, r.floor, b.check_in_date, b.check_out_date, b.guests, s.id AS stay_id,
      s.status AS stay_status, COALESCE(ros.housekeeping_status, 'CLEAN') AS housekeeping_status,
      COALESCE(ros.maintenance_status, 'NONE') AS maintenance_status
      FROM booking.bookings b JOIN booking.rooms r ON r.id = b.room_id
      LEFT JOIN booking.room_operation_statuses ros ON ros.room_id = r.id
      LEFT JOIN LATERAL (SELECT st.id, st.status FROM booking.stays st WHERE st.booking_id = b.id
        ORDER BY st.created_at DESC LIMIT 1) s ON true
      WHERE b.status = 'CONFIRMED' AND b.check_in_date = $1::date
        AND ($2::text IS NULL OR b.booking_code ILIKE '%' || $2 || '%' OR r.room_number ILIKE '%' || $2 || '%')
        AND ($3::text = 'ALL' OR ($3 = 'PENDING_CHECKIN' AND s.id IS NULL) OR ($3 = 'CHECKED_IN' AND s.status = 'CHECKED_IN'))
      ORDER BY r.floor NULLS LAST, r.room_number, b.booking_code`, [date, search ?? null, status]);
    return rows;
  }

  async getOperationsDepartures({ date, search, overdueOnly }) {
    const { rows } = await this.pool.query(`SELECT s.id AS stay_id, b.id AS booking_id, b.booking_code, s.room_id,
      r.room_number, r.name AS room_name, r.floor, b.check_in_date, b.check_out_date, b.guests,
      b.total_price, s.checked_in_at, (b.check_out_date < $1::date) AS "isOverdue"
      FROM booking.stays s JOIN booking.bookings b ON b.id = s.booking_id
      JOIN booking.rooms r ON r.id = s.room_id
      WHERE s.status = 'CHECKED_IN' AND b.check_out_date <= $1::date
        AND (NOT $3::boolean OR b.check_out_date < $1::date)
        AND ($2::text IS NULL OR b.booking_code ILIKE '%' || $2 || '%' OR r.room_number ILIKE '%' || $2 || '%')
      ORDER BY b.check_out_date, r.floor NULLS LAST, r.room_number`, [date, search ?? null, overdueOnly]);
    return rows;
  }

  async checkInStay({ bookingId, bookingCode, userId, userRole, notes, date }) {
    try {
      return await this.transaction(async (db) => {
        const selector = bookingId ? 'b.id = $1::uuid' : 'upper(b.booking_code) = upper($1)';
        const { rows } = await db.query(`SELECT b.id, b.booking_code, b.room_id, b.status, b.check_in_date,
          b.check_out_date, r.room_number, r.name AS room_name
          FROM booking.bookings b JOIN booking.rooms r ON r.id = b.room_id
          WHERE ${selector} FOR UPDATE OF b`, [bookingId ?? bookingCode]);
        const booking = rows[0];
        if (!booking) return { outcome: 'BOOKING_NOT_FOUND' };
        if (booking.status !== 'CONFIRMED') return { outcome: 'BOOKING_NOT_CONFIRMED' };
        const { rows: stays } = await db.query(`SELECT * FROM booking.stays
          WHERE booking_id = $1 AND status IN ('CHECKED_IN', 'CHECKED_OUT')
          ORDER BY checked_in_at DESC LIMIT 1 FOR UPDATE`, [booking.id]);
        if (stays[0]?.status === 'CHECKED_IN') return { outcome: 'OK', stay: stays[0], replayed: true,
          bookingCode: booking.booking_code, roomNumber: booking.room_number, roomName: booking.room_name };
        if (stays.length) return { outcome: 'ALREADY_CHECKED_IN' };
        if (date < String(booking.check_in_date).slice(0, 10)) return { outcome: 'CHECK_IN_NOT_STARTED' };
        if (date >= String(booking.check_out_date).slice(0, 10)) return { outcome: 'CHECK_IN_EXPIRED' };
        await db.query('SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE', [booking.room_id]);
        const { rows: occupied } = await db.query(
          `SELECT EXISTS (SELECT 1 FROM booking.stays WHERE room_id = $1 AND status = 'CHECKED_IN') AS occupied`,
          [booking.room_id],
        );
        if (occupied[0]?.occupied) return { outcome: 'ROOM_NOT_READY' };
        const { rows: statuses } = await db.query(`SELECT housekeeping_status, maintenance_status
          FROM booking.room_operation_statuses WHERE room_id = $1 FOR UPDATE`, [booking.room_id]);
        const roomStatus = statuses[0];
        if (roomStatus?.maintenance_status === 'IN_PROGRESS') return { outcome: 'ROOM_MAINTENANCE' };
        if (['DIRTY', 'CLEANING'].includes(roomStatus?.housekeeping_status)) return { outcome: 'ROOM_NOT_READY' };
        const { rows: created } = await db.query(`INSERT INTO booking.stays
          (booking_id, room_id, status, checked_in_at, checked_in_by, notes)
          VALUES ($1, $2, 'CHECKED_IN', now(), $3, $4) RETURNING *`,
        [booking.id, booking.room_id, userId, notes ?? '']);
        await this.writeOperationLog(db, { user: { id: userId, role: userRole }, action: 'STAY_CHECKED_IN',
          entityType: 'STAY', entityId: created[0].id, roomId: booking.room_id,
          summary: 'Guest checked in', metadata: { bookingId: booking.id } });
        return { outcome: 'OK', stay: created[0], bookingCode: booking.booking_code,
          roomNumber: booking.room_number, roomName: booking.room_name };
      });
    } catch (error) {
      if (error.code === '23505') {
        if (error.constraint === 'stays_one_active_room_uidx') return { outcome: 'ROOM_NOT_READY' };
        return { outcome: 'ALREADY_CHECKED_IN' };
      }
      throw error;
    }
  }

  async checkOutStay({ stayId, userId, userRole, notes }) {
    return this.transaction(async (db) => {
      const { rows } = await db.query(`SELECT s.*, b.total_price, b.user_id AS booking_user_id,
        b.booking_code, r.room_number, r.name AS room_name
        FROM booking.stays s
        JOIN booking.bookings b ON b.id = s.booking_id
        LEFT JOIN booking.rooms r ON r.id = s.room_id
        WHERE s.id = $1 FOR UPDATE OF s`, [stayId]);
      const stay = rows[0];
      if (!stay) return { outcome: 'STAY_NOT_FOUND' };
      if (stay.status === 'CHECKED_OUT') {
        const { rows: existingTasks } = await db.query(`SELECT id, room_id, stay_id, task_type, priority, status,
          created_by, created_at FROM booking.housekeeping_tasks
          WHERE stay_id = $1 AND task_type = 'CHECKOUT_CLEAN' ORDER BY created_at DESC LIMIT 1`, [stayId]);
        return { outcome: 'OK', stay, housekeepingTask: existingTasks[0] ?? null,
          totalPrice: Number(stay.total_price), replayed: true, eventId: null };
      }
      if (stay.status !== 'CHECKED_IN') return { outcome: 'STAY_NOT_CHECKED_IN' };
      const { rows: updatedRows } = await db.query(`UPDATE booking.stays SET status = 'CHECKED_OUT',
        checked_out_at = now(), checked_out_by = $2, notes = COALESCE($3, notes), updated_at = now()
        WHERE id = $1 RETURNING *`, [stayId, userId, notes ?? null]);
      const updatedStay = updatedRows[0];
      const { rows: taskRows } = await db.query(`INSERT INTO booking.housekeeping_tasks
        (room_id, stay_id, task_type, priority, status, created_by)
        VALUES ($1, $2, 'CHECKOUT_CLEAN', 'HIGH', 'PENDING', $3)
        RETURNING id, room_id, stay_id, task_type, priority, status, created_by, created_at`,
      [stay.room_id, stay.id, userId]);
      await db.query(`INSERT INTO booking.room_operation_statuses
        (room_id, housekeeping_status, updated_by, updated_at) VALUES ($1, 'DIRTY', $2, now())
        ON CONFLICT (room_id) DO UPDATE SET housekeeping_status = 'DIRTY',
        updated_by = EXCLUDED.updated_by, updated_at = now()`, [stay.room_id, userId]);
      const recipientUserId = stay.booking_user_id ?? userId;
      const payload = {
        stayId: stay.id,
        bookingId: stay.booking_id,
        booking_code: stay.booking_code ?? undefined,
        roomId: stay.room_id,
        room_number: stay.room_number ?? undefined,
        room_name: stay.room_name ?? undefined,
        userId,
        checkedOutAt: updatedStay.checked_out_at,
      };
      const { rows: outboxRows } = await db.query(`INSERT INTO booking.outbox_events (event_type, aggregate_id, user_id, payload)
        VALUES ('STAY_CHECKED_OUT', $1, $2, $3) RETURNING event_id`, [stay.id, recipientUserId, payload]);
      await this.writeOperationLog(db, { user: { id: userId, role: userRole }, action: 'STAY_CHECKED_OUT',
        entityType: 'STAY', entityId: stay.id, roomId: stay.room_id,
        summary: 'Guest checked out', metadata: { housekeepingTaskId: taskRows[0].id } });
      return {
        outcome: 'OK',
        stay: updatedStay,
        housekeepingTask: taskRows[0],
        totalPrice: Number(stay.total_price),
        eventId: outboxRows[0]?.event_id ?? null,
      };
    });
  }

  async transferStayRoom({ stayId, targetRoomId, reason, userId, userRole }) {
    try {
      return await this.transaction(async (db) => {
        const { rows } = await db.query(`SELECT s.*, b.id AS booking_id, b.guests, b.room_id AS booking_room_id,
          b.check_in_date, b.check_out_date, b.promotion_id, r.room_type AS source_room_type
          FROM booking.stays s JOIN booking.bookings b ON b.id = s.booking_id
          JOIN booking.rooms r ON r.id = s.room_id
          WHERE s.id = $1 FOR UPDATE OF s, b`, [stayId]);
        const stay = rows[0];
        if (!stay) return { outcome: 'STAY_NOT_FOUND' };
        if (stay.status !== 'CHECKED_IN') return { outcome: 'STAY_NOT_CHECKED_IN' };
        if (stay.room_id === targetRoomId) return { outcome: 'SAME_ROOM' };
        const { rows: rooms } = await db.query(`SELECT id, active, capacity, room_type FROM booking.rooms WHERE id = $1 FOR UPDATE`, [targetRoomId]);
        if (!rooms[0]) return { outcome: 'ROOM_NOT_FOUND' };
        if (stay.promotion_id && stay.source_room_type !== rooms[0].room_type) {
          return { outcome: 'ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL' };
        }
        if (!rooms[0].active || rooms[0].capacity < stay.guests) return { outcome: 'ROOM_UNAVAILABLE' };
        const readiness = await this.getRoomOperationReadiness(db, targetRoomId);
        if (readiness?.maintenance_status === 'IN_PROGRESS' || !['CLEAN', 'INSPECTED'].includes(readiness?.housekeeping_status)) {
          return { outcome: 'ROOM_UNAVAILABLE' };
        }
        const { rows: occupied } = await db.query(
          `SELECT EXISTS (SELECT 1 FROM booking.stays WHERE room_id = $1 AND status = 'CHECKED_IN') AS occupied`,
          [targetRoomId],
        );
        if (occupied[0]?.occupied) return { outcome: 'ROOM_UNAVAILABLE' };
        if (stay.check_in_date && stay.check_out_date) {
          const { rows: blocked } = await db.query(`SELECT EXISTS (
            SELECT 1 FROM booking.maintenance_requests mr
            WHERE mr.room_id = $1 AND mr.status IN ('OPEN', 'IN_PROGRESS')
              AND mr.block_start_date IS NOT NULL
              AND daterange(mr.block_start_date, COALESCE(mr.block_end_date, 'infinity'::date), '[)')
                && daterange($2::date, $3::date, '[)')
          ) AS blocked`, [targetRoomId, stay.check_in_date, stay.check_out_date]);
          if (blocked[0]?.blocked) return { outcome: 'ROOM_UNAVAILABLE' };
        }
        await db.query(`SELECT set_config('cloudstay.room_transfer_booking', $1, true),
          set_config('cloudstay.room_transfer_target', $2, true)`, [stay.booking_id, targetRoomId]);
        await db.query(`UPDATE booking.bookings SET room_id = $2, updated_at = now() WHERE id = $1`, [stay.booking_id, targetRoomId]);
        await db.query(`SELECT set_config('cloudstay.room_transfer_booking', '', true),
          set_config('cloudstay.room_transfer_target', '', true)`);
        const { rows: updated } = await db.query(`UPDATE booking.stays SET room_id = $2,
          notes = CASE WHEN COALESCE($3, '') = '' THEN notes ELSE concat_ws(E'\\n', NULLIF(notes, ''), 'Chuyển phòng: ' || $3) END,
          updated_at = now() WHERE id = $1 RETURNING *`, [stayId, targetRoomId, reason ?? '']);
        await db.query(`INSERT INTO booking.room_operation_statuses (room_id, housekeeping_status, updated_by, updated_at)
          VALUES ($1, 'DIRTY', $2, now()) ON CONFLICT (room_id) DO UPDATE SET housekeeping_status = 'DIRTY',
          updated_by = EXCLUDED.updated_by, updated_at = now()`, [stay.room_id, userId]);
        const { rows: tasks } = await db.query(`INSERT INTO booking.housekeeping_tasks
          (room_id, stay_id, task_type, priority, status, created_by)
          VALUES ($1, $2, 'CHECKOUT_CLEAN', 'HIGH', 'PENDING', $3)
          RETURNING id, room_id, stay_id, task_type, priority, status, created_by, created_at`, [stay.room_id, stayId, userId]);
        await this.writeOperationLog(db, { user: { id: userId, role: userRole }, action: 'STAY_ROOM_TRANSFERRED',
          entityType: 'STAY', entityId: stayId, roomId: targetRoomId,
          summary: 'Guest transferred to another room', metadata: { oldRoomId: stay.room_id, targetRoomId } });
        return { outcome: 'OK', stay: updated[0], oldRoomId: stay.room_id, targetRoomId,
          housekeepingTask: tasks[0] };
      });
    } catch (error) {
      if (error.code === '23P01' || error.code === '23505') return { outcome: 'ROOM_UNAVAILABLE' };
      throw error;
    }
  }

  async getRoomOperationReadiness(db, roomId) {
    const { rows } = await db.query(`SELECT COALESCE(housekeeping_status, 'CLEAN') AS housekeeping_status,
      COALESCE(maintenance_status, 'NONE') AS maintenance_status
      FROM booking.room_operation_statuses WHERE room_id = $1 FOR UPDATE`, [roomId]);
    return rows[0] || { housekeeping_status: 'CLEAN', maintenance_status: 'NONE' };
  }

  async getOperationsStays({ status, search, floor }) {
    const { rows } = await this.pool.query(`SELECT s.id AS stay_id, s.status, s.notes, s.checked_in_at,
      s.checked_out_at, b.id AS booking_id, b.booking_code, b.check_in_date, b.check_out_date, b.guests, b.total_price,
      r.id AS room_id, r.room_number, r.name AS room_name, r.floor
      FROM booking.stays s JOIN booking.bookings b ON b.id = s.booking_id
      JOIN booking.rooms r ON r.id = s.room_id
      WHERE ($1::text = 'ALL' OR s.status = $1)
        AND ($2::text IS NULL OR b.booking_code ILIKE '%' || $2 || '%' OR r.room_number ILIKE '%' || $2 || '%')
        AND ($3::int IS NULL OR r.floor = $3)
      ORDER BY s.checked_in_at DESC, r.floor NULLS LAST, r.room_number`, [status, search ?? null, floor ?? null]);
    return rows;
  }

  async updateRoomOperationStatus(roomId, { housekeepingStatus, maintenanceStatus }, user) {
    return this.transaction(async (db) => {
      const { rowCount } = await db.query('SELECT id FROM booking.rooms WHERE id = $1', [roomId]);
      if (!rowCount) return { outcome: 'NOT_FOUND' };
      const { rows } = await db.query(`INSERT INTO booking.room_operation_statuses
        (room_id, housekeeping_status, maintenance_status, updated_by, updated_at)
        VALUES ($1, COALESCE($2, 'CLEAN'), COALESCE($3, 'NONE'), $4, now())
        ON CONFLICT (room_id) DO UPDATE SET
          housekeeping_status = COALESCE($2, booking.room_operation_statuses.housekeeping_status),
          maintenance_status = COALESCE($3, booking.room_operation_statuses.maintenance_status),
          updated_by = EXCLUDED.updated_by, updated_at = now()
        RETURNING room_id, housekeeping_status, maintenance_status, updated_by, updated_at`,
      [roomId, housekeepingStatus ?? null, maintenanceStatus ?? null, user.id]);
      await this.writeOperationLog(db, { user, action: 'ROOM_OPERATION_STATUS_UPDATED',
        entityType: 'ROOM', entityId: roomId, roomId, summary: 'Room operation status updated',
        metadata: { housekeepingStatus: housekeepingStatus ?? null, maintenanceStatus: maintenanceStatus ?? null } });
      return { outcome: 'OK', status: rows[0] };
    });
  }

  async listHousekeepingTasks({ status, mine, userId, assignedTo, taskType, priority, roomId }) {
    const { rows } = await this.pool.query(`SELECT t.id, t.room_id, r.room_number, r.name AS room_name, r.floor,
      t.stay_id, t.assigned_to, t.task_type, t.priority, t.status, t.notes, t.due_at,
      t.started_at, t.completed_at, t.created_at, t.updated_at
      FROM booking.housekeeping_tasks t JOIN booking.rooms r ON r.id = t.room_id
      WHERE ($1::text IS NULL OR t.status = $1) AND (NOT $2::boolean OR t.assigned_to = $3)
        AND ($4::text IS NULL OR ($4 = 'UNASSIGNED' AND t.assigned_to IS NULL) OR t.assigned_to = $4)
        AND ($5::text IS NULL OR t.task_type = $5) AND ($6::text IS NULL OR t.priority = $6)
        AND ($7::uuid IS NULL OR t.room_id = $7)
      ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
        t.due_at NULLS LAST, t.created_at`,
    [status ?? null, mine, userId ?? null, assignedTo ?? null, taskType ?? null, priority ?? null, roomId ?? null]);
    return rows;
  }

  async findRoomBookingWarnings(db, { roomId, startDate, endDate, today }) {
    const { rows } = await db.query(`SELECT DISTINCT b.id AS booking_id, b.booking_code, b.check_in_date, b.check_out_date,
        CASE WHEN b.check_in_date >= $2::date AND b.check_in_date < $3::date AND NOT EXISTS (
          SELECT 1 FROM booking.stays s WHERE s.booking_id = b.id AND s.status = 'CHECKED_IN'
        ) THEN 'ARRIVING' ELSE 'OCCUPIED' END AS warning_type
      FROM booking.bookings b WHERE b.room_id = $1 AND b.status = 'CONFIRMED'
        AND b.check_in_date < $3::date
        AND (b.check_out_date > $2::date OR ($2::date <= $4::date AND $3::date > $4::date AND EXISTS (
          SELECT 1 FROM booking.stays s WHERE s.booking_id = b.id AND s.status = 'CHECKED_IN'
        )))
      ORDER BY b.check_in_date, b.booking_code`, [roomId, startDate, endDate, today]);
    return rows;
  }

  async createHousekeepingTask({ roomId, taskType, priority, assignedTo, dueAt, notes, user, warningStartDate, warningEndDate }) {
    return this.transaction(async (db) => {
      const { rows: rooms } = await db.query(`SELECT id, room_number, name AS room_name, floor
        FROM booking.rooms WHERE id = $1 FOR UPDATE`, [roomId]);
      const room = rooms[0];
      if (!room) return { outcome: 'ROOM_NOT_FOUND' };
      const warnings = await this.findRoomBookingWarnings(db, { roomId, startDate: warningStartDate,
        endDate: warningEndDate, today: user.today });
      const { rows } = await db.query(`INSERT INTO booking.housekeeping_tasks
        (room_id, task_type, priority, status, assigned_to, due_at, notes, created_by)
        VALUES ($1, $2, $3, 'PENDING', $4, $5, COALESCE($6, ''), $7)
        RETURNING id, room_id, stay_id, assigned_to, task_type, priority, status, notes, due_at,
          started_at, completed_at, created_by, created_at, updated_at`,
      [roomId, taskType, priority, assignedTo ?? null, dueAt ?? null, notes ?? null, user.id]);
      await this.writeOperationLog(db, { user, action: 'HOUSEKEEPING_TASK_CREATED',
        entityType: 'HOUSEKEEPING_TASK', entityId: rows[0].id, roomId,
        summary: 'Housekeeping task created', metadata: { taskType, priority } });
      return { outcome: 'OK', task: { ...rows[0], room_number: room.room_number,
        room_name: room.room_name, floor: room.floor }, warnings };
    });
  }

  async assignHousekeepingTask(taskId, changes, user) {
    return this.transaction(async (db) => {
      const { rows: tasks } = await db.query(`SELECT id, status FROM booking.housekeeping_tasks
        WHERE id = $1 FOR UPDATE`, [taskId]);
      const task = tasks[0];
      if (!task) return { outcome: 'NOT_FOUND' };
      if (['COMPLETED', 'CANCELLED'].includes(task.status)) return { outcome: 'TASK_CLOSED' };
      const hasAssignedTo = Object.hasOwn(changes, 'assignedTo');
      const hasPriority = Object.hasOwn(changes, 'priority');
      const hasDueAt = Object.hasOwn(changes, 'dueAt');
      const hasNotes = Object.hasOwn(changes, 'notes');
      const { rows } = await db.query(`UPDATE booking.housekeeping_tasks SET
        assigned_to = CASE WHEN $2::boolean THEN $3 ELSE assigned_to END,
        priority = CASE WHEN $4::boolean THEN $5 ELSE priority END,
        due_at = CASE WHEN $6::boolean THEN $7::timestamptz ELSE due_at END,
        notes = CASE WHEN $8::boolean THEN COALESCE($9, '') ELSE notes END,
        updated_at = now() WHERE id = $1
        RETURNING id, room_id, stay_id, assigned_to, task_type, priority, status, notes, due_at,
          started_at, completed_at, created_by, created_at, updated_at`,
      [taskId, hasAssignedTo, changes.assignedTo ?? null, hasPriority, changes.priority ?? null,
        hasDueAt, changes.dueAt ?? null, hasNotes, changes.notes ?? null]);
      const { rows: rooms } = await db.query(`SELECT room_number, name AS room_name, floor
        FROM booking.rooms WHERE id = $1`, [rows[0].room_id]);
      await this.writeOperationLog(db, { user, action: 'HOUSEKEEPING_TASK_ASSIGNED', entityType: 'HOUSEKEEPING_TASK',
        entityId: taskId, roomId: rows[0].room_id, summary: 'Housekeeping task assignment updated',
        metadata: { assigned: hasAssignedTo, priority: hasPriority } });
      return { outcome: 'OK', task: { ...rows[0], ...rooms[0] } };
    });
  }

  async updateHousekeepingTaskStatus(taskId, nextStatus, user) {
    return this.transaction(async (db) => {
      const { rows } = await db.query(`SELECT t.id, t.room_id, t.stay_id, t.assigned_to, t.task_type, t.priority,
        t.status, t.notes, t.due_at, t.started_at, t.completed_at, t.created_by, t.created_at, t.updated_at,
        r.room_number, r.name AS room_name, r.floor FROM booking.housekeeping_tasks t
        JOIN booking.rooms r ON r.id = t.room_id WHERE t.id = $1 FOR UPDATE OF t`, [taskId]);
      const task = rows[0];
      if (!task) return { outcome: 'NOT_FOUND' };
      if (user.role === 'HOUSEKEEPING' && task.assigned_to && task.assigned_to !== user.id) return { outcome: 'FORBIDDEN' };
      if (task.status === nextStatus) return { outcome: 'OK', task, unchanged: true };
      const allowed = { PENDING: ['IN_PROGRESS', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };
      if (!allowed[task.status]?.includes(nextStatus)) return { outcome: 'INVALID_TRANSITION', status: task.status };
      await db.query('SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE', [task.room_id]);
      const { rows: updated } = await db.query(`UPDATE booking.housekeeping_tasks SET status = $2,
        assigned_to = CASE WHEN $2 = 'IN_PROGRESS' AND assigned_to IS NULL THEN $3 ELSE assigned_to END,
        started_at = CASE WHEN $2 = 'IN_PROGRESS' THEN now() ELSE started_at END,
        completed_at = CASE WHEN $2 = 'COMPLETED' THEN now() ELSE completed_at END, updated_at = now()
        WHERE id = $1 RETURNING id, room_id, stay_id, assigned_to, task_type, priority, status, notes, due_at, started_at, completed_at, created_at, updated_at`,
      [taskId, nextStatus, user.id]);
      if (nextStatus === 'IN_PROGRESS') {
        await db.query(`INSERT INTO booking.room_operation_statuses (room_id, housekeeping_status, updated_by, updated_at)
          VALUES ($1, 'CLEANING', $2, now()) ON CONFLICT (room_id) DO UPDATE
          SET housekeeping_status = EXCLUDED.housekeeping_status, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [task.room_id, user.id]);
      } else if (['COMPLETED', 'CANCELLED'].includes(nextStatus) && task.status === 'IN_PROGRESS') {
        const { rows: activeTasks } = await db.query(`SELECT EXISTS (
          SELECT 1 FROM booking.housekeeping_tasks WHERE room_id = $1 AND status = 'IN_PROGRESS'
        ) AS has_active_task`, [task.room_id]);
        const housekeepingStatus = activeTasks[0].has_active_task
          ? 'CLEANING' : nextStatus === 'COMPLETED' ? 'CLEAN' : 'DIRTY';
        await db.query(`INSERT INTO booking.room_operation_statuses (room_id, housekeeping_status, updated_by, updated_at)
          VALUES ($1, $2, $3, now()) ON CONFLICT (room_id) DO UPDATE
          SET housekeeping_status = EXCLUDED.housekeeping_status, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [task.room_id, housekeepingStatus, user.id]);
      }
      await this.writeOperationLog(db, { user, action: 'HOUSEKEEPING_TASK_STATUS_UPDATED', entityType: 'HOUSEKEEPING_TASK',
        entityId: taskId, roomId: task.room_id, summary: 'Housekeeping task status updated', metadata: { status: nextStatus } });
      return { outcome: 'OK', task: updated[0] };
    });
  }

  async listMaintenanceRequests({ status, roomId, priority }) {
    const { rows } = await this.pool.query(`SELECT mr.*, r.room_number, r.name AS room_name, r.floor
      FROM booking.maintenance_requests mr JOIN booking.rooms r ON r.id = mr.room_id
      WHERE ($1::text IS NULL OR mr.status = $1) AND ($2::uuid IS NULL OR mr.room_id = $2)
        AND ($3::text IS NULL OR mr.priority = $3)
      ORDER BY CASE mr.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
        mr.created_at DESC`, [status ?? null, roomId ?? null, priority ?? null]);
    return rows;
  }

  async createMaintenanceRequest(input, user) {
    return this.transaction(async (db) => {
      const { rows: rooms } = await db.query('SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE', [input.roomId]);
      if (!rooms[0]) return { outcome: 'ROOM_NOT_FOUND' };
      const warningStartDate = input.blockStartDate ?? user.today;
      const warnings = await this.findRoomBookingWarnings(db, { roomId: input.roomId,
        startDate: warningStartDate, endDate: input.blockEndDate ?? addDays(warningStartDate, 1), today: user.today });
      const { rows } = await db.query(`INSERT INTO booking.maintenance_requests
        (room_id, title, description, priority, status, block_start_date, block_end_date, reported_by)
        VALUES ($1, $2, $3, $4, 'OPEN', $5, $6, $7) RETURNING *`,
      [input.roomId, input.title, input.description ?? '', input.priority, input.blockStartDate ?? null,
        input.blockEndDate ?? null, user.id]);
      await db.query(`INSERT INTO booking.room_operation_statuses (room_id, maintenance_status, updated_by, updated_at)
        VALUES ($1, 'NEEDED', $2, now()) ON CONFLICT (room_id) DO UPDATE
        SET maintenance_status = CASE WHEN booking.room_operation_statuses.maintenance_status = 'IN_PROGRESS'
          THEN 'IN_PROGRESS' ELSE 'NEEDED' END, updated_by = EXCLUDED.updated_by, updated_at = now()`, [input.roomId, user.id]);
      await this.writeOperationLog(db, { user, action: 'MAINTENANCE_CREATED', entityType: 'MAINTENANCE_REQUEST',
        entityId: rows[0].id, roomId: input.roomId, summary: 'Maintenance request created', metadata: { priority: input.priority } });
      return { outcome: 'OK', request: rows[0], warnings };
    });
  }

  async updateMaintenanceRequest(id, changes, user) {
    return this.transaction(async (db) => {
      const { rows } = await db.query('SELECT * FROM booking.maintenance_requests WHERE id = $1 FOR UPDATE', [id]);
      const current = rows[0];
      if (!current) return { outcome: 'NOT_FOUND' };
      const blockStartDate = changes.blockStartDate === undefined ? current.block_start_date : changes.blockStartDate;
      const blockEndDate = changes.blockEndDate === undefined ? current.block_end_date : changes.blockEndDate;
      if (current.status === changes.status && changes.blockStartDate === undefined && changes.blockEndDate === undefined) {
        return { outcome: 'OK', request: current, unchanged: true };
      }
      if (blockStartDate && blockEndDate && blockEndDate <= blockStartDate) return { outcome: 'INVALID_DATES' };
      await db.query('SELECT id FROM booking.rooms WHERE id = $1 FOR UPDATE', [current.room_id]);
      const { rows: updated } = await db.query(`UPDATE booking.maintenance_requests SET status = $2,
        block_start_date = $3, block_end_date = $4,
        resolved_by = CASE WHEN $2 = 'RESOLVED' THEN $5 WHEN $2 IN ('OPEN', 'IN_PROGRESS') THEN NULL ELSE resolved_by END,
        resolved_at = CASE WHEN $2 = 'RESOLVED' THEN now() WHEN $2 IN ('OPEN', 'IN_PROGRESS') THEN NULL ELSE resolved_at END,
        updated_at = now() WHERE id = $1 RETURNING *`, [id, changes.status, blockStartDate, blockEndDate, user.id]);
      const { rows: active } = await db.query(`SELECT
        bool_or(status = 'IN_PROGRESS') AS has_in_progress, count(*)::int AS open_count
        FROM booking.maintenance_requests WHERE room_id = $1 AND status IN ('OPEN', 'IN_PROGRESS')`, [current.room_id]);
      const maintenanceStatus = active[0].has_in_progress ? 'IN_PROGRESS' : active[0].open_count ? 'NEEDED' : 'NONE';
      await db.query(`INSERT INTO booking.room_operation_statuses (room_id, maintenance_status, updated_by, updated_at)
        VALUES ($1, $2, $3, now()) ON CONFLICT (room_id) DO UPDATE
        SET maintenance_status = EXCLUDED.maintenance_status, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [current.room_id, maintenanceStatus, user.id]);
      await this.writeOperationLog(db, { user, action: 'MAINTENANCE_STATUS_UPDATED', entityType: 'MAINTENANCE_REQUEST',
        entityId: id, roomId: current.room_id, summary: 'Maintenance request status updated', metadata: { status: changes.status } });
      return { outcome: 'OK', request: updated[0] };
    });
  }

  async listStayRequests({ status, category, roomId, bookingId, userId, includeUser = false }) {
    const userColumn = includeUser ? ', sr.user_id' : '';
    const { rows } = await this.pool.query(`SELECT sr.id, sr.stay_id, sr.booking_id, sr.room_id, sr.category,
      sr.title, sr.notes, sr.status, sr.handled_by, sr.handled_at, sr.created_at, sr.updated_at,
      b.booking_code, r.room_number, r.name AS room_name, r.floor${userColumn}
      FROM booking.stay_requests sr JOIN booking.bookings b ON b.id = sr.booking_id
      JOIN booking.rooms r ON r.id = sr.room_id
      WHERE ($1::text IS NULL OR sr.status = $1) AND ($2::text IS NULL OR sr.category = $2)
        AND ($3::uuid IS NULL OR sr.room_id = $3) AND ($4::uuid IS NULL OR sr.booking_id = $4)
        AND ($5::text IS NULL OR sr.user_id = $5)
      ORDER BY sr.created_at DESC`, [status ?? null, category ?? null, roomId ?? null, bookingId ?? null, userId ?? null]);
    return rows;
  }

  async createStayRequest({ bookingId, userId, category, title, notes }) {
    return this.transaction(async (db) => {
      const { rows: bookings } = await db.query(`SELECT id, user_id, room_id FROM booking.bookings WHERE id = $1 FOR UPDATE`, [bookingId]);
      const booking = bookings[0];
      if (!booking) return { outcome: 'BOOKING_NOT_FOUND' };
      if (booking.user_id !== userId) return { outcome: 'FORBIDDEN' };
      const { rows: stays } = await db.query(`SELECT id FROM booking.stays WHERE booking_id = $1 AND status = 'CHECKED_IN'
        ORDER BY checked_in_at DESC LIMIT 1 FOR UPDATE`, [bookingId]);
      if (!stays[0]) return { outcome: 'NO_ACTIVE_STAY' };
      const { rows } = await db.query(`INSERT INTO booking.stay_requests
        (stay_id, booking_id, room_id, user_id, category, title, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [stays[0].id, bookingId, booking.room_id, userId, category, title, notes ?? '']);
      await this.writeOperationLog(db, { user: { id: userId, role: 'CUSTOMER' }, action: 'STAY_REQUEST_CREATED',
        entityType: 'STAY_REQUEST', entityId: rows[0].id, roomId: booking.room_id,
        summary: 'Guest stay request created', metadata: { category } });
      return { outcome: 'OK', request: rows[0] };
    });
  }

  async updateStayRequestStatus(id, status, user) {
    return this.transaction(async (db) => {
      const { rows } = await db.query('SELECT * FROM booking.stay_requests WHERE id = $1 FOR UPDATE', [id]);
      const current = rows[0];
      if (!current) return { outcome: 'NOT_FOUND' };
      if (current.status === status) return { outcome: 'OK', request: current, unchanged: true };
      const allowed = { PENDING: ['IN_PROGRESS', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };
      if (!allowed[current.status]?.includes(status)) return { outcome: 'INVALID_TRANSITION', currentStatus: current.status };
      const { rows: updated } = await db.query(`UPDATE booking.stay_requests SET status = $2, handled_by = $3,
        handled_at = now(), updated_at = now() WHERE id = $1 RETURNING *`, [id, status, user.id]);
      await this.writeOperationLog(db, { user, action: 'STAY_REQUEST_STATUS_UPDATED', entityType: 'STAY_REQUEST',
        entityId: id, roomId: current.room_id, summary: 'Stay request status updated', metadata: { status } });
      return { outcome: 'OK', request: updated[0] };
    });
  }

  async getRoomUsageAnalytics({ startDate, endDate }) {
    const { rows: summaryRows } = await this.pool.query(`WITH period AS (
        SELECT $1::date AS start_date, $2::date AS end_date
      ), active_rooms AS (SELECT * FROM booking.rooms WHERE active = true),
      period_usage AS (SELECT COALESCE(sum(LEAST(b.check_out_date, p.end_date) - GREATEST(b.check_in_date, p.start_date)), 0)::int AS nights
        FROM booking.bookings b CROSS JOIN period p WHERE b.status = 'CONFIRMED'
          AND b.check_in_date < p.end_date AND b.check_out_date > p.start_date),
      current_occupancy AS (SELECT count(DISTINCT s.room_id)::int AS count FROM booking.stays s
        JOIN active_rooms r ON r.id = s.room_id WHERE s.status = 'CHECKED_IN'),
      vacant AS (SELECT count(*)::int AS count FROM active_rooms r
        WHERE NOT EXISTS (SELECT 1 FROM booking.stays s WHERE s.room_id = r.id AND s.status = 'CHECKED_IN')
          AND NOT EXISTS (SELECT 1 FROM booking.room_operation_statuses ros
            WHERE ros.room_id = r.id AND ros.maintenance_status = 'IN_PROGRESS')
          AND NOT EXISTS (SELECT 1 FROM booking.maintenance_requests mr
            WHERE mr.room_id = r.id AND mr.status = 'IN_PROGRESS')),
      maintenance AS (SELECT count(DISTINCT r.id)::int AS count FROM active_rooms r
        LEFT JOIN booking.room_operation_statuses ros ON ros.room_id = r.id
        WHERE ros.maintenance_status = 'IN_PROGRESS' OR EXISTS (SELECT 1 FROM booking.maintenance_requests mr
          WHERE mr.room_id = r.id AND mr.status = 'IN_PROGRESS'))
      SELECT (SELECT count(*)::int FROM active_rooms) AS active_rooms, current_occupancy.count AS occupied_rooms,
        maintenance.count AS maintenance_rooms, period_usage.nights AS total_used_nights,
        vacant.count AS vacant_rooms,
        CASE WHEN (SELECT count(*) FROM active_rooms) = 0 OR $2::date <= $1::date THEN 0
          ELSE round(period_usage.nights::numeric * 100 / ((SELECT count(*) FROM active_rooms) * ($2::date - $1::date)), 2) END AS occupancy_rate
      FROM current_occupancy, maintenance, period_usage, vacant`, [startDate, endDate]);
    const [floorResult, typeResult] = await Promise.all([
      this.pool.query(`SELECT r.floor, count(DISTINCT r.id)::int AS active_rooms,
        COALESCE(sum(GREATEST(0, LEAST(b.check_out_date, $2::date) - GREATEST(b.check_in_date, $1::date)))
          FILTER (WHERE b.id IS NOT NULL), 0)::int AS used_nights
        FROM booking.rooms r LEFT JOIN booking.bookings b ON b.room_id = r.id AND b.status = 'CONFIRMED'
          AND b.check_in_date < $2::date AND b.check_out_date > $1::date
        WHERE r.active = true GROUP BY r.floor ORDER BY r.floor NULLS LAST`, [startDate, endDate]),
      this.pool.query(`SELECT r.room_type, count(DISTINCT r.id)::int AS active_rooms,
        COALESCE(sum(GREATEST(0, LEAST(b.check_out_date, $2::date) - GREATEST(b.check_in_date, $1::date)))
          FILTER (WHERE b.id IS NOT NULL), 0)::int AS used_nights
        FROM booking.rooms r LEFT JOIN booking.bookings b ON b.room_id = r.id AND b.status = 'CONFIRMED'
          AND b.check_in_date < $2::date AND b.check_out_date > $1::date
        WHERE r.active = true GROUP BY r.room_type ORDER BY r.room_type`, [startDate, endDate])
    ]);
    return { ...summaryRows[0], startDate, endDate,
      byFloor: floorResult.rows, byRoomType: typeResult.rows };
  }

  async listOperationLogs({ action, entityType, roomId, startDate, endDate, page, limit }) {
    const offset = (page - 1) * limit;
    const [countResult, pageResult] = await Promise.all([
      this.pool.query(`SELECT count(*)::int AS total FROM booking.operation_logs
        WHERE ($1::text IS NULL OR action = $1) AND ($2::text IS NULL OR entity_type = $2)
          AND ($3::uuid IS NULL OR room_id = $3) AND ($4::date IS NULL OR created_at >= $4::date)
          AND ($5::date IS NULL OR created_at < ($5::date + 1))`,
      [action ?? null, entityType ?? null, roomId ?? null, startDate ?? null, endDate ?? null]),
      this.pool.query(`SELECT l.id, l.actor_id, l.actor_role, l.action, l.entity_type, l.entity_id,
      l.room_id, r.room_number, r.name AS room_name, l.summary, l.metadata, l.created_at
      FROM booking.operation_logs l
      LEFT JOIN booking.rooms r ON r.id = l.room_id
      WHERE ($1::text IS NULL OR l.action = $1)
        AND ($2::text IS NULL OR l.entity_type = $2) AND ($3::uuid IS NULL OR l.room_id = $3)
        AND ($4::date IS NULL OR l.created_at >= $4::date)
        AND ($5::date IS NULL OR l.created_at < ($5::date + 1))
      ORDER BY l.created_at DESC, l.id DESC LIMIT $6 OFFSET $7`,
    [action ?? null, entityType ?? null, roomId ?? null, startDate ?? null, endDate ?? null, limit, offset])
    ]);
    return { data: pageResult.rows, meta: { page, limit, total: countResult.rows[0].total } };
  }

  async writeOperationLog(db, { user, action, entityType, entityId, roomId = null, summary, metadata = {} }) {
    await db.query(`INSERT INTO booking.operation_logs
      (actor_id, actor_role, action, entity_type, entity_id, room_id, summary, metadata)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [user.id, user.role, action, entityType, String(entityId), roomId, summary, JSON.stringify(metadata)]);
  }

  async transaction(work) {
    const client = await this.pool.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
