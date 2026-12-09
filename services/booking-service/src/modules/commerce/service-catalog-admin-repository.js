const fields = `id, name, description, image_url, price AS price_amount, currency,
  status AS availability_status, version, updated_at, updated_by`;

export class ServiceCatalogAdminRepository {
  constructor(pool) { this.pool = pool; }

  async list({ q, status, page, limit }) {
    const { rows: [result] } = await this.pool.query(`
      WITH counts AS (
        SELECT count(*)::int AS total, (count(*) FILTER (WHERE status = 'AVAILABLE'))::int AS available,
          (count(*) FILTER (WHERE status = 'UNAVAILABLE'))::int AS unavailable
        FROM booking.hotel_services
      ), filtered AS (
        SELECT ${fields} FROM booking.hotel_services
        WHERE ($1::text IS NULL OR strpos(lower(name), lower($1)) > 0)
          AND ($2::text IS NULL OR status = $2)
      ), listing AS (
        SELECT * FROM filtered ORDER BY name ASC, id ASC LIMIT $3 OFFSET $4
      )
      SELECT (SELECT count(*)::int FROM filtered) AS total, row_to_json(counts) AS summary,
        COALESCE((SELECT json_agg(listing ORDER BY name ASC, id ASC) FROM listing), '[]'::json) AS data
      FROM counts
    `, [q, status, limit, (page - 1) * limit]);
    return { data: result.data, meta: { page, limit, total: result.total, summary: result.summary } };
  }

  async create({ name, description, price_amount, image_url = null, availability_status = 'UNAVAILABLE' }, actor) {
    const { rows: [item] } = await this.pool.query(`
      INSERT INTO booking.hotel_services (name, description, price, currency, image_url, status, updated_at, updated_by)
      VALUES ($1,$2,$3,'VND',$4,$5,clock_timestamp(),$6)
      RETURNING ${fields}
    `, [name, description, price_amount, image_url, availability_status, actor]);
    return item;
  }

  async update(id, edit, actor) {
    const { rows: [item] } = await this.pool.query(`
      UPDATE booking.hotel_services
      SET name = COALESCE($3, name), description = COALESCE($4, description),
        price = COALESCE($5, price), status = COALESCE($6, status),
        image_url = CASE WHEN $7::boolean THEN $8 ELSE image_url END,
        version = version + 1, updated_at = clock_timestamp(), updated_by = $9
      WHERE id = $1 AND version = $2 AND version < 9007199254740991
      RETURNING ${fields}
    `, [id, edit.expected_version, edit.name, edit.description, edit.price_amount,
      edit.availability_status, Object.hasOwn(edit, 'image_url'), edit.image_url, actor]);
    return item ?? null;
  }

  async exists(id) {
    const { rowCount } = await this.pool.query('SELECT 1 FROM booking.hotel_services WHERE id = $1', [id]);
    return rowCount > 0;
  }
}
