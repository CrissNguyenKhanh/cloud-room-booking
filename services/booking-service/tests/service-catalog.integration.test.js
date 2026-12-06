import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { ServiceCatalogRepository } from '../src/modules/commerce/service-catalog-repository.js';
import { assertCatalogFixtureConfig, seedCatalogFixtures } from '../scripts/seed-service-catalog-fixtures.js';

const enabled = process.env.H12_CATALOG_PG_ENABLED === 'true';

test('H12 isolated PostgreSQL: catalog constraints, HTTP, ordering and fixture rerun', { skip: !enabled }, async () => {
  const env = process.env;
  const config = assertCatalogFixtureConfig(env);
  const client = new pg.Client({ connectionString: env.BOOKING_DATABASE_URL });
  try {
    await client.connect();
    const { rows: [identity] } = await client.query('SELECT current_database() AS database, session_user AS role');
    assert.equal(identity.database, config.target.database);
    assert.equal(identity.role, config.target.role);
    const repository = new ServiceCatalogRepository(client);
    const app = createApp({ pool: client, config: {
      nodeEnv: 'test', serviceName: 'booking-service',
      catalogImageHosts: env.SERVICE_CATALOG_IMAGE_HOSTS?.split(',').map((host) => host.trim().toLowerCase())
    }, mediaStorage: {} });
    const read = async () => (await request(app).get('/api/v1/services').set('X-Request-Id', 'h12-pg').expect(200)
      .expect('X-Request-Id', 'h12-pg')).body.data;
    const fixtureIds = ['6e1ffcda-aa3a-47b4-8611-c794b340dc32', '6e1ffcda-aa3a-47b4-8611-c794b340dc33'];
    const before = await read();
    if (env.H12_CATALOG_EXPECT_EMPTY === 'true') assert.deepEqual(before, []);
    const nonFixtureRows = (rows) => rows.filter(({ id }) => !fixtureIds.includes(id));

    for (const [name, description, price, currency, status, image] of [
      ['', 'Description', 0, 'VND', 'AVAILABLE', null],
      ['\t', 'Description', 0, 'VND', 'AVAILABLE', null],
      ['Name', ' ', 0, 'VND', 'AVAILABLE', null],
      ['Name', 'Trailing newline\n', 0, 'VND', 'AVAILABLE', null],
      ['Name', 'Description', -1, 'VND', 'AVAILABLE', null],
      ['Name', 'Description', 0, 'USD', 'AVAILABLE', null],
      ['Name', 'Description', 0, 'VND', 'UNKNOWN', null],
      ['Name', 'Description', 0, 'VND', 'AVAILABLE', 'http://example.test/image'],
    ]) {
      await client.query('BEGIN');
      try {
        await assert.rejects(client.query(`
          INSERT INTO booking.hotel_services(name, description, price, currency, status, image_url)
          VALUES ($1, $2, $3, $4, $5, $6)`, [name, description, price, currency, status, image]),
        { code: '23514' });
      } finally {
        await client.query('ROLLBACK');
      }
    }

    const orderedIds = [randomUUID(), randomUUID()].sort();
    const lastId = randomUUID();
    const ids = new Set([...orderedIds, lastId]);
    await client.query('BEGIN');
    try {
      await client.query(`
        INSERT INTO booking.hotel_services (id, name, description, price, currency, status)
        VALUES ($1, 'H12 Z', 'Synthetic fixture', 0, 'VND', 'AVAILABLE'),
               ($2, 'H12 A', 'Synthetic fixture', 0, 'VND', 'AVAILABLE'),
               ($3, 'H12 A', 'Synthetic fixture', 0, 'VND', 'UNAVAILABLE')
      `, [lastId, orderedIds[1], orderedIds[0]]);
      const ordered = (await read()).filter(({ id }) => ids.has(id));
      assert.deepEqual(ordered.map(({ id }) => id), [...orderedIds, lastId]);
      assert.equal(ordered[0].availability_status, 'UNAVAILABLE');
    } finally {
      await client.query('ROLLBACK');
    }

    await seedCatalogFixtures(client, config);
    const once = await read();
    await seedCatalogFixtures(client, config);
    const twice = await read();
    assert.deepEqual(twice, once);
    assert.deepEqual(nonFixtureRows(twice), nonFixtureRows(before));
    assert.deepEqual(twice.filter(({ id }) => fixtureIds.includes(id)).map((row) =>
      [row.id, row.price_amount, row.currency, row.availability_status, row.image_url]), [
      [fixtureIds[0], 120000, 'VND', 'AVAILABLE', config.imageUrl],
      [fixtureIds[1], 0, 'VND', 'UNAVAILABLE', null],
    ]);
    assert.deepEqual(twice.map(({ image_url: _image, ...row }) => row),
      (await repository.list()).map(({ image_url: _image, ...row }) => row));
  } finally {
    await client.end();
  }
});
