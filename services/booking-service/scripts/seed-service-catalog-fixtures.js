import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { z } from 'zod';

const fixtureShape = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  image_url: z.url({ protocol: /^https$/ }).nullable(),
  description: z.string().trim().min(1).max(1000),
  price: z.number().int().min(0).max(2_147_483_647),
  currency: z.literal('VND'),
  status: z.enum(['AVAILABLE', 'UNAVAILABLE'])
});

export function validateCatalogFixture(fixture) {
  const checked = fixtureShape.safeParse(fixture);
  if (!checked.success) throw new Error('Invalid H12 catalog fixture');
  return checked.data;
}

const fixtures = [
  ['6e1ffcda-aa3a-47b4-8611-c794b340dc32', 'Dịch vụ kiểm thử A', 'Mục tổng hợp dùng để kiểm tra dịch vụ có giá.', 120000, 'AVAILABLE'],
  ['6e1ffcda-aa3a-47b4-8611-c794b340dc33', 'Dịch vụ kiểm thử B', 'Mục tổng hợp dùng để kiểm tra dịch vụ giá 0.', 0, 'UNAVAILABLE'],
];

function parseTarget(input, expected = false) {
  const url = new URL(input);
  const role = decodeURIComponent(url.username);
  const database = decodeURIComponent(url.pathname.slice(1));
  const allowedOptions = new Set(['sslmode', 'channel_binding']);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname || !role || !database ||
      url.hash || [...url.searchParams.keys()].some((key) => !allowedOptions.has(key)) ||
      (expected && (url.password || url.search))) throw new Error();
  return { host: url.hostname, port: url.port || '5432', role, database };
}

export function assertCatalogFixtureConfig(env) {
  if (env.H12_CATALOG_FIXTURE_ENABLED !== 'true' || !['test', 'development'].includes(env.NODE_ENV)) {
    throw new Error('H12 fixtures require explicit test environment authorization');
  }
  try {
    const expected = parseTarget(env.H12_CATALOG_LAB_TARGET, true);
    const target = parseTarget(env.BOOKING_DATABASE_URL);
    if (Object.keys(expected).some((field) => expected[field] !== target[field])) throw new Error();
    let imageUrl = env.H12_CATALOG_FIXTURE_IMAGE_URL || null;
    if (imageUrl) {
      const image = new URL(imageUrl);
      if (image.protocol !== 'https:' || image.username || image.password || image.port || image.search || image.hash ||
          image.hostname !== env.H12_CATALOG_FIXTURE_IMAGE_HOST?.toLowerCase()) throw new Error();
      imageUrl = image.href;
    }
    return { target, imageUrl };
  } catch {
    throw new Error('Invalid H12 fixture target or image configuration');
  }
}

export async function seedCatalogFixtures(client, { target, imageUrl }) {
  const records = fixtures.map(([id, name, description, price, status]) => validateCatalogFixture({
    id, name, image_url: status === 'AVAILABLE' ? imageUrl ?? null : null, description, price, currency: 'VND', status
  }));
  const { rows: [identity] } = await client.query('SELECT current_database() AS database, session_user AS role');
  if (identity.database !== target.database || identity.role !== target.role) {
    throw new Error('Connected database and role do not match the H12 lab target');
  }
  await client.query('BEGIN');
  try {
    for (const { id, name, image_url, description, price, status } of records) {
      await client.query(`
        INSERT INTO booking.hotel_services (id, name, image_url, description, price, currency, status)
        VALUES ($1, $2, $3, $4, $5, 'VND', $6)
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, image_url = EXCLUDED.image_url,
          description = EXCLUDED.description, price = EXCLUDED.price, currency = EXCLUDED.currency,
          status = EXCLUDED.status
      `, [id, name, image_url, description, price, status]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function run(env) {
  const config = assertCatalogFixtureConfig(env);
  const client = new pg.Client({ connectionString: env.BOOKING_DATABASE_URL });
  try {
    await client.connect();
    await seedCatalogFixtures(client, config);
    console.log('H12 synthetic catalog fixtures prepared.');
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.env).catch((error) => {
    console.error(error.code ? `Unable to seed H12 fixtures (${error.code})` : error.message);
    process.exitCode = 1;
  });
}
