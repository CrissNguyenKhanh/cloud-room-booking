export class NotificationRepository {
  constructor(pool) { this.pool = pool; }

  async create(event) {
    const inserted = await this.pool.query(
      `INSERT INTO notification.notifications
       (event_id, user_id, type, payload, admin_visible)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (event_id) DO NOTHING RETURNING *`,
      [event.event_id, event.user_id, event.event_type, event.payload, event.adminVisible],
    );
    if (inserted.rowCount) return { notification: inserted.rows[0], created: true };
    const existing = await this.pool.query('SELECT * FROM notification.notifications WHERE event_id = $1', [event.event_id]);
    return { notification: existing.rows[0], created: false };
  }

  async listByUser(userId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM notification.notifications WHERE user_id = $1 ORDER BY created_at DESC',
      [userId],
    );
    return rows;
  }

  async listForAdmin(adminUserId) {
    const { rows } = await this.pool.query(
      `SELECT n.id, n.event_id, n.user_id, n.type, n.payload,
       CASE WHEN n.admin_visible THEN r.read_at ELSE n.read_at END AS read_at,
       n.created_at, n.admin_visible
       FROM notification.notifications n
       LEFT JOIN notification.admin_notification_reads r
         ON r.notification_id = n.id AND r.admin_user_id = $1
       WHERE n.admin_visible = true OR n.user_id = $1
       ORDER BY n.created_at DESC`,
      [adminUserId],
    );
    return rows;
  }

  async listNotifications({ actorId, isAdmin = false, status = 'all', type = null, page = 1, limit = 50 }) {
    const offset = (page - 1) * limit;
    if (!isAdmin) {
      const { rows } = await this.pool.query(
        `SELECT n.id, n.event_id, n.user_id, n.type, n.payload, n.read_at, n.created_at, n.admin_visible,
                count(*) OVER()::int AS total_count
         FROM notification.notifications n
         WHERE n.user_id = $1
           AND ($2::text IS NULL OR n.type = $2)
           AND ($3::text = 'all'
             OR ($3::text = 'unread' AND n.read_at IS NULL)
             OR ($3::text = 'read' AND n.read_at IS NOT NULL))
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT $4 OFFSET $5`,
        [actorId, type, status, limit, offset],
      );
      return {
        notifications: rows.map(({ total_count: _total, ...row }) => row),
        total: rows[0]?.total_count ?? 0,
      };
    }

    const { rows } = await this.pool.query(
      `WITH scoped AS (
         SELECT n.id, n.event_id, n.user_id, n.type, n.payload,
                CASE WHEN n.admin_visible THEN r.read_at ELSE n.read_at END AS read_at,
                n.created_at, n.admin_visible
         FROM notification.notifications n
         LEFT JOIN notification.admin_notification_reads r
           ON r.notification_id = n.id AND r.admin_user_id = $1
         WHERE (n.admin_visible = true OR n.user_id = $1)
           AND ($2::text IS NULL OR n.type = $2)
       )
       SELECT id, event_id, user_id, type, payload, read_at, created_at, admin_visible,
              count(*) OVER()::int AS total_count
       FROM scoped
       WHERE ($3::text = 'all'
         OR ($3::text = 'unread' AND read_at IS NULL)
         OR ($3::text = 'read' AND read_at IS NOT NULL))
       ORDER BY created_at DESC, id DESC
       LIMIT $4 OFFSET $5`,
      [actorId, type, status, limit, offset],
    );
    return {
      notifications: rows.map(({ total_count: _total, ...row }) => row),
      total: rows[0]?.total_count ?? 0,
    };
  }

  async countUnread({ actorId, isAdmin = false }) {
    if (!isAdmin) {
      const { rows } = await this.pool.query(
        `SELECT count(*)::int AS unread_count
         FROM notification.notifications
         WHERE user_id = $1 AND read_at IS NULL`,
        [actorId],
      );
      return rows[0]?.unread_count ?? 0;
    }

    const { rows } = await this.pool.query(
      `SELECT count(*)::int AS unread_count
       FROM notification.notifications n
       LEFT JOIN notification.admin_notification_reads r
         ON r.notification_id = n.id AND r.admin_user_id = $1
       WHERE (n.admin_visible = true AND r.read_at IS NULL)
          OR (n.admin_visible = false AND n.user_id = $1 AND n.read_at IS NULL)`,
      [actorId],
    );
    return rows[0]?.unread_count ?? 0;
  }

  async markRead(id, userId) {
    const { rows } = await this.pool.query(
      `UPDATE notification.notifications SET read_at = COALESCE(read_at, now())
       WHERE id = $1 AND user_id = $2 RETURNING *`,
      [id, userId],
    );
    return rows[0] || null;
  }

  async markReadByAdmin(id, adminUserId) {
    const receipt = await this.pool.query(
      `WITH admin_read AS (
         INSERT INTO notification.admin_notification_reads AS existing (notification_id, admin_user_id)
         SELECT n.id, $2 FROM notification.notifications n
         WHERE n.id = $1 AND n.admin_visible = true
         ON CONFLICT (notification_id, admin_user_id)
         DO UPDATE SET read_at = existing.read_at
         RETURNING notification_id, read_at
       )
       SELECT n.id, n.event_id, n.user_id, n.type, n.payload, admin_read.read_at,
         n.created_at, n.admin_visible
       FROM admin_read
       JOIN notification.notifications n ON n.id = admin_read.notification_id`,
      [id, adminUserId],
    );
    if (receipt.rows[0]) return receipt.rows[0];
    return this.markRead(id, adminUserId);
  }

  async markAllRead({ actorId, isAdmin = false }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      let updatedCount = 0;

      if (!isAdmin) {
        const res = await client.query(
          `UPDATE notification.notifications
           SET read_at = now()
           WHERE user_id = $1 AND read_at IS NULL`,
          [actorId],
        );
        updatedCount = res.rowCount;
      } else {
        const adminInserted = await client.query(
          `INSERT INTO notification.admin_notification_reads (notification_id, admin_user_id)
           SELECT n.id, $1
           FROM notification.notifications n
           WHERE n.admin_visible = true
           ON CONFLICT (notification_id, admin_user_id) DO NOTHING`,
          [actorId],
        );
        const ownUpdated = await client.query(
          `UPDATE notification.notifications
           SET read_at = now()
           WHERE user_id = $1 AND admin_visible = false AND read_at IS NULL`,
          [actorId],
        );
        updatedCount = adminInserted.rowCount + ownUpdated.rowCount;
      }

      await client.query('COMMIT');
      return { updated_count: updatedCount, unread_count: 0 };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
