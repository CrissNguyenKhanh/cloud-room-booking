export class ServiceCatalogRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async list() {
    const { rows } = await this.pool.query(`
      SELECT id, name, image_url, description, price AS price_amount, currency,
        status AS availability_status
      FROM booking.hotel_services
      ORDER BY name ASC, id ASC
    `);
    return rows;
  }
}
