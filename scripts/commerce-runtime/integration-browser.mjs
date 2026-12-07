import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { evidence, requireService, runCase } from './support.mjs';

const identity = 'http://127.0.0.1:3001';
const revenue = '/api/v1/reports/revenue?from=2002-01-01&to=2002-01-04&timezone=Asia%2FHo_Chi_Minh&granularity=day';
const jwt = requireService('booking-service')('jsonwebtoken');

async function call(base, path, { token, method = 'GET', body, headers, status = 200 } = {}) {
  const res = await fetch(base + path, {
    method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json();
  if (res.status !== status) {
    const code = data.error?.code;
    const error = new Error('Unexpected integration HTTP status');
    error.code = /^\w{1,24}$/.test(code ?? '') ? 'HTTP_' + res.status + '_' + code : 'HTTP_' + res.status;
    throw error;
  }
  return data;
}

export async function verifyIntegrationBrowser({ browser, login, primary, backend, sql, credentials, pageWidth }) {
  const managerEmail = 'integration-manager@example.test';
  const receptionEmail = 'integration-reception@example.test';
  const roleLogin = async (email) => {
    const { data: session } = await call(identity, '/api/v1/auth/login', {
      method: 'POST', body: { email, password: credentials.password },
    });
    const { data: user } = await call(identity, '/api/v1/users/me', { token:session.access_token });
    return { ...session, user };
  };
  let admin, manager, reception;
  await runCase(['014/TC-03'], 'live Identity staff provisioning, JWT expiry, locking, revocation and role changes', async () => {
    admin = (await roleLogin('staff@example.test')).access_token;
    const provision = (email, role) => call(identity, '/api/v1/admin/staff', { token: admin, method: 'POST', status: 201,
      body: { email, role, password: credentials.password, full_name: 'Commerce Lab ' + role } });
    await provision(managerEmail, 'MANAGER');
    await provision(receptionEmail, 'RECEPTIONIST');
    await provision('integration-revoked@example.test', 'MANAGER');
    manager = await roleLogin(managerEmail);
    reception = await roleLogin(receptionEmail);
    const { user: target, access_token: previous } = await roleLogin('integration-revoked@example.test');
    const patch = (body) => call(identity, '/api/v1/admin/staff/' + target.id, { token: admin, method: 'PATCH', body });
    await call(backend, revenue, { token: previous });
    await patch({ status: 'LOCKED' });
    assert.equal((await call(backend, revenue, { token: previous, status: 403 })).error.code, 'ACCOUNT_LOCKED');
    await patch({ status: 'ACTIVE', role: 'RECEPTIONIST' });
    assert.equal((await call(backend, revenue, { token: previous, status: 401 })).error.code, 'SESSION_REVOKED');
    const reassigned = await roleLogin('integration-revoked@example.test');
    assert.equal(reassigned.user.role, 'RECEPTIONIST');
    await call(backend, revenue, { token: reassigned.access_token, status: 403 });
    const expired = jwt.sign({ role:'MANAGER', status:'ACTIVE', sv:1 }, credentials.jwt, {
      issuer:'commerce-runtime', audience:'commerce-runtime', subject:manager.user.id, expiresIn:-1,
    });
    assert.equal((await call(backend, revenue, { token:expired, status:401 })).error.code, 'INVALID_TOKEN');
    const customer = await roleLogin('customer@example.test');
    const legacy = jwt.sign({ role:'USER', status:'ACTIVE' }, credentials.jwt, {
      issuer:'commerce-runtime', audience:'commerce-runtime', subject:customer.user.id, expiresIn:60,
    });
    await call(backend, '/api/v1/membership/me', { token:legacy });
    await call(backend, '/api/v1/operations/rooms', { token:legacy, status:403 });
    await call(identity, '/internal/v1/users/' + customer.user.id + '/status', { status:401 });
    await call(identity, '/api/v1/admin/dashboard', { token:manager.access_token, status:403 });
    await call(backend, '/api/v1/refunds/staff/payments/' + randomUUID(), {
      token:reception.access_token, method:'POST', body:{ reason:'Unauthorized demo action' },
      headers:{ 'Idempotency-Key':randomUUID() }, status:403,
    });
  });

  await runCase(['014/TC-04'], 'Chromium MANAGER and RECEPTIONIST real sessions with Commerce and Operations route boundaries', async () => {
    const managerPage = await browser.newPage({ viewport:{ width:1280,height:850 } });
    const frontDesk = await browser.newPage({ viewport:{ width:360,height:800 } });
    const customer = await browser.newPage({ viewport:{ width:360,height:800 } });
    try {
      for (const page of [managerPage, frontDesk, customer]) page.setDefaultTimeout(12000);
      await login(managerPage, managerEmail);
      await managerPage.goto(primary + '/reports/revenue');
      await managerPage.getByRole('heading', { name:'Thống kê thực thu MOCK' }).waitFor();
      await managerPage.getByRole('table').waitFor();
      await managerPage.screenshot({ path:join(evidence,'integration-manager.png'), fullPage:true });
      await managerPage.goto(primary + '/admin');
      await managerPage.waitForURL('**/forbidden');
      await login(frontDesk, receptionEmail);
      await frontDesk.goto(primary + '/services/manage');
      await frontDesk.getByRole('heading', { name:/quản lý.*dịch vụ|đơn dịch vụ/i }).first().waitFor();
      assert.ok(await pageWidth(frontDesk));
      await frontDesk.screenshot({ path:join(evidence,'integration-reception.png'), fullPage:true });
      await frontDesk.goto(primary + '/operations');
      await frontDesk.getByRole('navigation', { name:'Điều hướng vận hành' }).waitFor();
      await frontDesk.goto(primary + '/reports/revenue');
      await frontDesk.waitForURL('**/forbidden');
      await login(customer, 'customer@example.test');
      await customer.goto(primary + '/operations');
      await customer.waitForURL('**/forbidden');
      await customer.goto(primary + '/reports/revenue');
      await customer.waitForURL('**/forbidden');
    } finally {
      await Promise.all([managerPage.close(), frontDesk.close(), customer.close()]);
    }
  });

  await runCase(['014/TC-05'], 'real Booking and Notification preserve created/refund-cancel outbox and replay once', async () => {
    const login = await roleLogin('other@example.test');
    const room = randomUUID();
    await sql.query(`INSERT INTO booking.rooms(id,name,capacity,room_number,room_type,price_per_night)
      VALUES($1::uuid,'Runtime notification test',2,'I-'||left($1::uuid::text,8),'standard',100000)`, [room]);
    const { rows: [date] } = await sql.query(`SELECT ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+5)::text AS from,
      ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+6)::text AS to`);
    const booking = (await call(backend, '/api/v1/bookings', { token:login.access_token, method:'POST', status:201,
      headers:{ 'Idempotency-Key':randomUUID(), 'X-Request-Id':'integration-outbox-create' },
      body:{ room_id:room, check_in_date:date.from, check_out_date:date.to, guests:1 },
    })).data;
    const payment = (await call(backend, '/api/v1/bookings/' + booking.id + '/payments', {
      token:login.access_token, method:'POST', status:201,
      headers:{ 'Idempotency-Key':randomUUID() }, body:{ provider:'MOCK' },
    })).data;
    assert.equal(payment.status, 'SUCCEEDED');
    const write = { token:admin, method:'POST', status:201, headers:{ 'Idempotency-Key':randomUUID() },
      body:{ reason:'Synthetic outbox verification' } };
    const route = '/api/v1/refunds/staff/payments/' + payment.id;
    const refund = (await call(backend, route, write)).data;
    const replay = (await call(backend, route, { ...write, status:200 })).data;
    assert.equal(refund.id, replay.id);
    const events = () => sql.query(`SELECT o.event_type, o.status, n.type,
      (SELECT count(*)::int FROM notification.notifications x WHERE x.event_id=o.event_id) AS deliveries
      FROM booking.outbox_events o LEFT JOIN notification.notifications n ON n.event_id=o.event_id
      WHERE aggregate_id=$1 ORDER BY event_type`, [booking.id]).then(({ rows }) => rows);
    assert.deepEqual(await events(), [
      { event_type:'BOOKING_CANCELLED', status:'SENT', type:'BOOKING_CANCELLED', deliveries:1 },
      { event_type:'BOOKING_CREATED', status:'SENT', type:'BOOKING_CREATED', deliveries:1 },
    ]);
  });
}
