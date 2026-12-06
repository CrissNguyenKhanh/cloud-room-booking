const profile = 'id, membership_code, status, joined_at, updated_at, version';

export class MembershipRepository {
  constructor(pool) { this.pool = pool; }

  async findOwn(userId) {
    const { rows } = await this.pool.query(
      `SELECT ${profile} FROM booking.memberships WHERE user_id = $1`, [userId]);
    return rows[0] ?? null;
  }

  async enroll(userId) {
    const { rows } = await this.pool.query(`
      INSERT INTO booking.memberships (user_id) VALUES ($1)
      ON CONFLICT (user_id) DO NOTHING
      RETURNING ${profile}
    `, [userId]);
    if (rows[0]) return { membership: rows[0], created: true };
    // The next statement sees the committed winner of the unique constraint.
    return { membership: await this.findOwn(userId), created: false };
  }

  async updateStatus(userId, status, version) {
    const { rows } = await this.pool.query(`
      UPDATE booking.memberships
      SET status = $2, version = version + 1, updated_at = GREATEST(updated_at, clock_timestamp())
      WHERE user_id = $1 AND version = $3 AND status <> $2 AND version < 2147483647
      RETURNING ${profile}
    `, [userId, status, version]);
    return rows[0] ?? null;
  }

  async findById(id) {
    const { rows } = await this.pool.query(
      `SELECT ${profile} FROM booking.memberships WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }

  async list({ q, status, page, limit }) {
    const { rows: [result] } = await this.pool.query(`
      WITH filtered AS (
        SELECT ${profile} FROM booking.memberships
        WHERE ($1::text IS NULL OR membership_code LIKE $1 || '%')
          AND ($2::text IS NULL OR status = $2)
      ), listing AS (
        SELECT * FROM filtered ORDER BY joined_at DESC, id DESC LIMIT $3 OFFSET $4
      )
      SELECT (SELECT count(*)::int FROM filtered) AS total,
        COALESCE((SELECT jsonb_agg(listing ORDER BY joined_at DESC, id DESC) FROM listing), '[]'::jsonb) AS data
    `, [q, status, limit, (page - 1) * limit]);
    return { data: result.data, meta: { page, limit, total: result.total } };
  }
}
