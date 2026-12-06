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
