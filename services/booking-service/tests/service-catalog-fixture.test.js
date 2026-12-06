import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCatalogFixtureConfig, seedCatalogFixtures, validateCatalogFixture } from '../scripts/seed-service-catalog-fixtures.js';

test('fixture validation accepts VND zero and rejects invalid amounts and currency', () => {
  const data = {
    id: '6e1ffcda-aa3a-47b4-8611-c794b340dc32', name: 'Dịch vụ thử', image_url: null,
    description: 'Mô tả thử', price: 0, currency: 'VND', status: 'AVAILABLE'
  };
  assert.deepEqual(validateCatalogFixture(data), data);
  for (const price of [0.5, '0', -1, 2_147_483_648]) {
    assert.throws(() => validateCatalogFixture({ ...data, price }));
  }
  assert.throws(() => validateCatalogFixture({ ...data, currency: 'USD' }));
});

test('fixture setup rejects production, redirecting connection options and an unapproved image', () => {
  const env = { NODE_ENV: 'test', H12_CATALOG_FIXTURE_ENABLED: 'true',
    H12_CATALOG_LAB_TARGET: 'postgresql://h12@lab.example/catalog',
    BOOKING_DATABASE_URL: 'postgresql://h12:fixture@lab.example/catalog?sslmode=require' };
  assert.equal(assertCatalogFixtureConfig(env).target.database, 'catalog');
  assert.throws(() => assertCatalogFixtureConfig({ ...env, NODE_ENV: 'production' }));
  assert.throws(() => assertCatalogFixtureConfig({ ...env, H12_CATALOG_FIXTURE_ENABLED: 'false' }));
  assert.throws(() => assertCatalogFixtureConfig({ ...env, BOOKING_DATABASE_URL: env.BOOKING_DATABASE_URL + '&host=other' }));
  assert.throws(() => assertCatalogFixtureConfig({ ...env, H12_CATALOG_FIXTURE_IMAGE_URL: 'https://unapproved.test/a' }));
});

test('fixture refuses a mismatched connection before any write and rolls back a failed write', async () => {
  const target = { database: 'catalog', role: 'h12' };
  const calls = [];
  const query = async (sql) => {
    calls.push(sql.trim().split(/\s/)[0]);
    if (sql.startsWith('SELECT')) return { rows: [target] };
    if (sql.includes('INSERT')) throw new Error('Fixture failure');
  };
  await assert.rejects(() => seedCatalogFixtures({ query }, { target: { ...target, role: 'other' } }));
  assert.deepEqual(calls, ['SELECT']);
  calls.length = 0;
  await assert.rejects(() => seedCatalogFixtures({ query }, { target }), /Fixture failure/);
  assert.deepEqual(calls, ['SELECT', 'BEGIN', 'INSERT', 'ROLLBACK']);
});
