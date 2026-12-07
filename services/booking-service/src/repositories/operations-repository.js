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
        AND st.status = 'CHECKED_IN' ORDER BY st.created_at DESC LIMIT 1) s ON true
      WHERE b.status = 'CONFIRMED' AND b.check_in_date = $1::date
        AND ($2::text IS NULL OR b.booking_code ILIKE '%' || $2 || '%' OR r.room_number ILIKE '%' || $2 || '%')
        AND ($3::text = 'ALL' OR ($3 = 'PENDING_CHECKIN' AND s.id IS NULL) OR ($3 = 'CHECKED_IN' AND s.id IS NOT NULL))
      ORDER BY r.floor NULLS LAST, r.room_number, b.booking_code`, [date, search ?? null, status]);
    return rows;
  }

  async getOperationsDepartures({ date, search, overdueOnly }) {
    const { rows } = await this.pool.query(`SELECT s.id AS stay_id, b.id AS booking_id, b.booking_code, s.room_id,
      r.room_number, r.name AS room_name, r.floor, b.check_in_date, b.check_out_date, b.guests,
      s.checked_in_at, (b.check_out_date < $1::date) AS "isOverdue"
      FROM booking.stays s JOIN booking.bookings b ON b.id = s.booking_id
      JOIN booking.rooms r ON r.id = s.room_id
      WHERE s.status = 'CHECKED_IN' AND b.check_out_date <= $1::date
        AND (NOT $3::boolean OR b.check_out_date < $1::date)
        AND ($2::text IS NULL OR b.booking_code ILIKE '%' || $2 || '%' OR r.room_number ILIKE '%' || $2 || '%')
      ORDER BY b.check_out_date, r.floor NULLS LAST, r.room_number`, [date, search ?? null, overdueOnly]);
    return rows;
  }

  async updateRoomOperationStatus(roomId, { housekeepingStatus, maintenanceStatus }, userId) {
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
      [roomId, housekeepingStatus ?? null, maintenanceStatus ?? null, userId]);
      return { outcome: 'OK', status: rows[0] };
    });
  }

  async listHousekeepingTasks({ status, mine, userId }) {
    const { rows } = await this.pool.query(`SELECT t.id, t.room_id, r.room_number, r.name AS room_name,
      t.stay_id, t.assigned_to, t.task_type, t.priority, t.status, t.notes, t.due_at,
      t.started_at, t.completed_at, t.created_at, t.updated_at
      FROM booking.housekeeping_tasks t JOIN booking.rooms r ON r.id = t.room_id
      WHERE ($1::text IS NULL OR t.status = $1) AND (NOT $2::boolean OR t.assigned_to = $3)
      ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
        t.due_at NULLS LAST, t.created_at`, [status ?? null, mine, userId ?? null]);
    return rows;
  }

  async updateHousekeepingTaskStatus(taskId, nextStatus, user) {
    return this.transaction(async (db) => {
      const { rows } = await db.query(`SELECT id, room_id, assigned_to, status FROM booking.housekeeping_tasks WHERE id = $1 FOR UPDATE`, [taskId]);
      const task = rows[0];
      if (!task) return { outcome: 'NOT_FOUND' };
      if (user.role === 'HOUSEKEEPING' && task.assigned_to && task.assigned_to !== user.id) return { outcome: 'FORBIDDEN' };
      const allowed = { PENDING: ['IN_PROGRESS', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };
      if (!allowed[task.status]?.includes(nextStatus)) return { outcome: 'INVALID_TRANSITION', status: task.status };
      const { rows: updated } = await db.query(`UPDATE booking.housekeeping_tasks SET status = $2,
        assigned_to = CASE WHEN $2 = 'IN_PROGRESS' AND assigned_to IS NULL THEN $3 ELSE assigned_to END,
        started_at = CASE WHEN $2 = 'IN_PROGRESS' THEN now() ELSE started_at END,
        completed_at = CASE WHEN $2 = 'COMPLETED' THEN now() ELSE completed_at END, updated_at = now()
        WHERE id = $1 RETURNING id, room_id, stay_id, assigned_to, task_type, priority, status, notes, due_at, started_at, completed_at, created_at, updated_at`,
      [taskId, nextStatus, user.id]);
      if (nextStatus === 'IN_PROGRESS' || nextStatus === 'COMPLETED') {
        const housekeepingStatus = nextStatus === 'IN_PROGRESS' ? 'CLEANING' : 'CLEAN';
        await db.query(`INSERT INTO booking.room_operation_statuses (room_id, housekeeping_status, updated_by, updated_at)
          VALUES ($1, $2, $3, now()) ON CONFLICT (room_id) DO UPDATE
          SET housekeeping_status = EXCLUDED.housekeeping_status, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [task.room_id, housekeepingStatus, user.id]);
      } else if (nextStatus === 'CANCELLED' && task.status === 'IN_PROGRESS') {
        const { rows: activeTasks } = await db.query(`SELECT EXISTS (
          SELECT 1 FROM booking.housekeeping_tasks WHERE room_id = $1 AND status = 'IN_PROGRESS'
        ) AS has_active_task`, [task.room_id]);
        if (!activeTasks[0].has_active_task) {
          await db.query(`INSERT INTO booking.room_operation_statuses (room_id, housekeeping_status, updated_by, updated_at)
            VALUES ($1, 'DIRTY', $2, now()) ON CONFLICT (room_id) DO UPDATE
            SET housekeeping_status = 'DIRTY', updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [task.room_id, user.id]);
        }
      }
      return { outcome: 'OK', task: updated[0] };
    });
  }

  async transaction(work) {
    const client = await this.pool.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
