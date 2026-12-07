import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { configFor, evidence, Pool, record, requireDisposableRunner, root, runCase, temp } from './support.mjs';

import { verifyIntegrationBrowser } from './integration-browser.mjs';
import { verifyRevenueBrowser } from './revenue-browser.mjs';
import { verifyPromotionBrowser } from './promotion-browser.mjs';
import { verifyInvoiceBrowser } from './invoice-browser.mjs';
import { verifyRefundBrowser } from './refund-browser.mjs';
import { verifyTierBrowser } from './tier-browser.mjs';
import { verifyLoyaltyBrowser } from './loyalty-browser.mjs';
import { verifyMembershipBrowser } from './membership-browser.mjs';

requireDisposableRunner();
const manifest = await readFile(join(temp, 'commerce-browser-fixture.json'), 'utf8').then(JSON.parse);
const { credentials, bookings, modes, fixtureCatalog, customer, other, tierCustomer, refundCustomer, invoiceCustomer, invoiceRoom, promotionCustomer, promotionRoom } = manifest;
const { url, target } = configFor('commerce_clean');
assert.ok(Object.values(manifest.cleanEnv).includes(url));
assert.equal(manifest.cleanEnv.PAYMENT_MOCK_LAB_TARGET, target);
const { chromium } = await import(join(temp, 'commerce-playwright/node_modules/playwright/index.mjs'));
const primary = 'http://127.0.0.1:5173';
const backend = 'http://127.0.0.1:3002';
const services = [];
const exec = promisify(execFile);
const testEnv = {
  ...process.env, NODE_ENV: 'test', IDENTITY_DATABASE_URL: url, BOOKING_DATABASE_URL: url,
  NOTIFICATION_DATABASE_URL: url, FRONTEND_ORIGIN: primary,
  IDENTITY_SERVICE_URL: 'http://127.0.0.1:3001', NOTIFICATION_SERVICE_URL: 'http://127.0.0.1:3003',
  JWT_SECRET: credentials.jwt, JWT_ISSUER: 'commerce-runtime', JWT_AUDIENCE: 'commerce-runtime',
  INTERNAL_SERVICE_KEY: credentials.internal, PAYMENT_MOCK_DEMO_ENABLED: 'true',
  PAYMENT_MOCK_LAB_TARGET: target, PAYMENT_MOCK_FIXTURES: JSON.stringify(modes),
  SERVICE_CATALOG_IMAGE_HOSTS: 'catalog-image.example.test'
};
const sql = new Pool({ connectionString: url, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
let browser;
function service(entry, cwd, env, args = []) {
  const child = spawn(process.execPath, [entry, ...args], { cwd, env, stdio: 'ignore' });
  services.push(child);
}
async function ready(url) {
  for (let step = 0; step < 60; step += 1) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return; }
    catch { /* Wait for startup. */ }
    await delay(250);
  }
  throw new Error('Service startup timeout');
}
async function login(page, email) {
  await page.goto(primary + '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL((url) => url.pathname !== '/login');
}
function pageWidth(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
}
const panel = (page) => page.locator('.payment-panel');
const present = (page, text) => panel(page).getByText(text, { exact: true }).waitFor();
const payButton = (page, name = 'Thanh toán mô phỏng') => panel(page).getByRole('button', { name, exact: true });
async function payPage(page, booking) {
  await page.goto(primary + '/booking/success/' + booking);
  await panel(page).waitFor();
}
async function rows(id) {
  return (await sql.query('SELECT id,status,idempotency_key,amount::int FROM booking.payments WHERE booking_id=$1 ORDER BY created_at,id', [id])).rows;
}
async function loseFirstPost(page, booking, expected) {
  let count = 0;
  await page.route(`**/api/v1/bookings/${booking}/payments`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    count += 1;
    const result = await route.fetch();
    if (count !== 1) return route.fulfill({ response: result });
    const body = await result.json();
    if (result.status() !== 201 || body.data?.status !== expected) return route.fulfill({ response: result });
    return route.fulfill({ response: result, status: 503, json: { error: { code: 'TEST_RESPONSE_LOST' } } });
  });
  return () => count;
}

try {
  for (const [name, port] of [['identity-service',3001],['booking-service',3002],['notification-service',3003]]) {
    service('src/server.js', join(root,'services',name), { ...testEnv, PORT: String(port) });
  }
  const frontend = join(temp, 'commerce-fe');
  service('node_modules/vite/bin/vite.js', frontend, process.env, ['preview','--host','127.0.0.1','--port','5173','--strictPort']);
  try {
    await Promise.all([primary, 'http://127.0.0.1:3001/ready', backend + '/ready', 'http://127.0.0.1:3003/ready'].map(ready));
    browser = await chromium.launch();
  } catch {
    await record(['H02/TC-03','H02/TC-04','H02/TC-12','H02/TC-13','H02/TC-16','H02/TC-18','H02/TC-32','H12/TC-19','H12/TC-20','003/TC-19','004/TC-16','005/TC-12','006/TC-07','007/TC-07','007/TC-08','008/TC-09','008/TC-10','009/TC-04','009/TC-05','010/TC-05','011/TC-05','012/TC-05','013/TC-05','013/TC-06','013/TC-07'],
      'BLOCKED_ENVIRONMENT', 'real services or Chromium startup unavailable');
    throw new Error('Browser environment did not start');
  }

  const user = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const manager = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  for (const page of [user, manager]) page.setDefaultTimeout(9000);
  await login(user, 'customer@example.test');
  await login(manager, 'staff@example.test');
  await runCase(['H02/TC-03'], 'live FAILURE renders browser status and persists one failed attempt', async () => {
    await payPage(user, bookings.failure);
    await payButton(user).click();
    await present(user, 'Thanh toán thất bại');
    await payButton(user, 'Thử lại thanh toán').waitFor();
    const attempts = await rows(bookings.failure);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, 'FAILED');
  });
  await runCase(['H02/TC-04'], 'live FAIL_ONCE retry and same-key replay preserve two distinct attempts', async () => {
    await payPage(user, bookings.retry);
    const first = user.waitForResponse((res) => res.url().endsWith('/payments') && res.request().method() === 'POST');
    await payButton(user).click();
    const response = await first;
    const result = (await response.json()).data;
    assert.equal(result.status, 'FAILED');
    const headers = await response.request().allHeaders();
    const replay = await user.request.post(backend + `/api/v1/bookings/${bookings.retry}/payments`, {
      headers: { authorization: headers.authorization, 'Idempotency-Key': headers['idempotency-key'] },
      data: { provider: 'MOCK' }
    });
    assert.equal(replay.status(), 200);
    assert.equal((await replay.json()).data.id, result.id);
    assert.equal(replay.headers()['idempotency-replayed'], 'true');
    await payButton(user, 'Thử lại thanh toán').click();
    await present(user, 'Đã thanh toán');
    const attempts = await rows(bookings.retry);
    assert.deepEqual(attempts.map((attempt) => attempt.status), ['FAILED','SUCCEEDED']);
    assert.notEqual(attempts[0].idempotency_key, attempts[1].idempotency_key);
    assert.notEqual(attempts[0].id, attempts[1].id);
  });
  await runCase(['H02/TC-32'], 'real-mode FAIL_ONCE success is durable in Booking Result and My Bookings', async () => {
    await payPage(user,bookings.retry);
    await user.reload();
    await present(user, 'Đã thanh toán');
    await panel(user).getByText('MOCK',{exact:true}).waitFor();
    const attempts = await rows(bookings.retry);
    assert.deepEqual(attempts.map((attempt) => attempt.status), ['FAILED','SUCCEEDED']);
    assert.notEqual(attempts[0].idempotency_key, attempts[1].idempotency_key);
    assert.equal(attempts[1].amount, 100000);
    const { rows: [{ booking_code: code }] } = await sql.query('SELECT booking_code FROM booking.bookings WHERE id=$1', [bookings.retry]);
    await user.goto(primary + '/bookings');
    await user.getByRole('tab', { name:'Sắp tới', exact:true }).click();
    const card = user.locator('article.booking-card').filter({ hasText: code });
    await card.getByText('Đã thanh toán', { exact: true }).waitFor();
    await user.screenshot({ path: join(evidence, 'customer-bookings.png') });
  });
  await runCase(['H02/TC-12'], 'committed SUCCESS then lost response, GET only reconciliation', async () => {
    await payPage(user, bookings.lostSuccess);
    const posted = await loseFirstPost(user, bookings.lostSuccess, 'SUCCEEDED');
    await payButton(user).click();
    await present(user, 'Chưa xác nhận');
    await panel(user).getByRole('alert').waitFor();
    assert.equal((await rows(bookings.lostSuccess))[0].status,'SUCCEEDED');
    await payButton(user, 'Kiểm tra trạng thái').click();
    await present(user, 'Đã thanh toán');
    assert.equal(posted(),1);
    assert.equal((await rows(bookings.lostSuccess)).length,1);
  });
  await runCase(['H02/TC-13'], 'committed FAILED then lost response, GET keeps old key until POST replay', async () => {
    await payPage(user, bookings.lostFailure);
    const posted = await loseFirstPost(user, bookings.lostFailure, 'FAILED');
    await payButton(user).click();
    await present(user, 'Chưa xác nhận');
    await panel(user).getByRole('alert').waitFor();
    const [saved] = await rows(bookings.lostFailure);
    assert.equal(saved.status, 'FAILED');
    await payButton(user, 'Kiểm tra trạng thái').click();
    const replayed = user.waitForResponse((res) => res.url().endsWith('/payments') && res.status() === 200);
    await payButton(user, 'Gửi lại cùng yêu cầu').click();
    assert.equal((await (await replayed).json()).data.id, saved.id);
    await payButton(user, 'Thử lại thanh toán').waitFor();
    assert.equal(posted(), 2);
    assert.equal((await rows(bookings.lostFailure)).length, 1);
  });
  await runCase(['H02/TC-18'], 'cancelled booking retains readable failure history and cannot be paid or replayed', async () => {
    const initial = user.waitForResponse((res) => res.url().endsWith(`/${bookings.unitPaidThenCancelled}/payment`) && res.status() === 200);
    await payPage(user, bookings.unitPaidThenCancelled);
    await present(user, 'Thanh toán thất bại');
    await panel(user).getByText('Booking đã hủy nên không thể thanh toán.').waitFor();
    assert.equal(await payButton(user).count(), 0);
    assert.equal(await payButton(user, 'Thử lại thanh toán').count(), 0);
    const read = await (await initial).request().allHeaders();
    for (const key of ['ci-cancelled-original','ci-cancelled-different']) {
      const response = await user.request.post(backend + `/api/v1/bookings/${bookings.unitPaidThenCancelled}/payments`, {
        headers: { authorization: read.authorization, 'Idempotency-Key': key }, data: { provider: 'MOCK' }
      });
      assert.equal(response.status(),409);
      assert.equal((await response.json()).error.code,'BOOKING_NOT_PAYABLE');
    }
    assert.deepEqual((await rows(bookings.unitPaidThenCancelled)).map((row) => row.status), ['FAILED']);
  });
  await runCase(['H02/TC-16'], 'browser without stored intent stays read-only while guarded recovery CLI changes exactly one stale row', async () => {
    const booking = bookings.labCliPending;
    const pending = async (id, key) => (await sql.query(`
      INSERT INTO booking.payments(booking_id,user_id,provider,amount,currency,status,idempotency_key)
      SELECT id,user_id,'MOCK',total_price,'VND','PENDING',$2 FROM booking.bookings WHERE id=$1
      RETURNING id
    `,[id,key])).rows[0].id;
    const targetId = await pending(booking,'ci-cli-pending');
    const outsideId = await pending(bookings.unitOther,'ci-cli-outside');
    const age = (id) => sql.query("UPDATE booking.payments SET created_at=clock_timestamp()-interval '31 seconds' WHERE id=$1",[id]);
    await age(outsideId);
    const recover = (id, env = testEnv) => exec(process.execPath,['services/booking-service/scripts/recover-mock-payment.js',id],{
      cwd:root,env,timeout:12000
    }).then(({stdout}) => JSON.parse(stdout));
    await assert.rejects(recover('not-a-uuid'), {code:1});
    await assert.rejects(recover(targetId,{...testEnv,PAYMENT_MOCK_LAB_TARGET:target + '_wrong'}), {code:1});
    for (const id of [outsideId, targetId]) assert.equal((await recover(id)).recovered,false);
    let posts = 0;
    const observe = (request) => {
      if (request.method() === 'POST' && request.url().endsWith(`/${booking}/payments`)) posts += 1;
    };
    user.on('request',observe);
    try {
      await payPage(user,booking);
      await user.evaluate(() => sessionStorage.clear());
      await user.reload();
      await present(user,'Đang xử lý');
      await payButton(user,'Kiểm tra trạng thái').click();
      await present(user,'Đang xử lý');
      assert.equal(await payButton(user,'Gửi lại cùng yêu cầu').count(),0);
      assert.equal(await payButton(user).count(),0);
      assert.equal(posts,0);
      await age(targetId);
      const result = await recover(targetId);
      assert.deepEqual(result,{payment_id:targetId,recovered:true});
      assert.deepEqual((await rows(booking)).map((row) => [row.id,row.status]),[[targetId,'FAILED']]);
      assert.deepEqual((await rows(bookings.unitOther)).map((row) => [row.id,row.status]),[[outsideId,'PENDING']]);
      assert.equal((await recover(targetId)).recovered,false);
    } finally { user.off('request',observe); }
  });

  const guest = await browser.newPage({ viewport: { width: 360, height: 850 } });
  guest.setDefaultTimeout(9000);
  await guest.goto(primary + '/services');
  await guest.getByRole('heading', { name: 'Dịch vụ kiểm thử A', exact: true }).waitFor();
  await guest.getByRole('heading', { name: 'Dịch vụ kiểm thử B', exact: true }).waitFor();
  assert.equal(await pageWidth(guest), true);
  console.log('Public catalog real-mode smoke: both PostgreSQL fixture rows visible');
  await runCase(['H12/TC-19'], 'H12-CR-01 guest catalog, live reload, scoped CTA and zero writes', async () => {
    const image = 'https://catalog-image.example.test/fixture.png';
    const pixels = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    await guest.route(image,(route) => route.fulfill({contentType:'image/png',body:pixels}));
    const first = guest.locator('article').filter({hasText:'Dịch vụ kiểm thử A'});
    const second = guest.locator('article').filter({hasText:'Dịch vụ kiểm thử B'});
    try {
      await sql.query('UPDATE booking.hotel_services SET image_url=$1 WHERE id=$2',[image,fixtureCatalog]);
      const fetched = guest.waitForResponse((res) => res.url() === backend + '/api/v1/services' && res.status() === 200);
      const snapshot = () => sql.query(`SELECT
        (SELECT count(*)::int FROM booking.payments) AS payments,
        (SELECT count(*)::int FROM booking.service_orders) AS orders,
        (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM booking.hotel_services s) AS catalog
      `).then(({rows}) => rows[0]);
      const baseline = await snapshot();
      await guest.reload();
      const reply = await fetched;
      assert.ok(!(await reply.request().allHeaders()).authorization);
      await first.getByText('Đang khả dụng',{exact:true}).waitFor();
      await second.getByText('Tạm không khả dụng',{exact:true}).waitFor();
      assert.equal((await first.locator('strong').textContent()).replace(/\D/g,''),'120000');
      assert.equal((await second.locator('strong').textContent()).replace(/\D/g,''),'0');
      await first.getByText('Mục tổng hợp dùng để kiểm tra dịch vụ có giá.',{exact:true}).waitFor();
      await first.scrollIntoViewIfNeeded();
      await guest.waitForFunction((url) => [...document.images].some((img) => img.src === url && img.naturalWidth > 0),image);
      assert.deepEqual(await snapshot(),baseline);
      await sql.query("UPDATE booking.hotel_services SET description='Synthetic reload revision' WHERE id=$1",[fixtureCatalog]);
      const updated = await snapshot();
      await guest.reload();
      await first.getByText('Synthetic reload revision',{exact:true}).waitFor();
      await guest.screenshot({path:join(evidence,'public-catalog-reload.png')});
      const action = first.getByRole('link',{name:'Đặt dịch vụ',exact:true});
      assert.equal(await action.count(),1);
      assert.equal(await action.getAttribute('href'),`/services/${fixtureCatalog}/order`);
      assert.equal(await second.getByRole('link',{name:'Đặt dịch vụ',exact:true}).count(),0);
      assert.equal(await guest.locator('.service-catalog').getByRole('link',{name:/thanh toán/i}).count(),0);
      assert.equal(await guest.locator('.service-catalog').getByRole('button',{name:/thanh toán/i}).count(),0);
      assert.deepEqual(await snapshot(),updated);
      await action.click();
      await guest.waitForURL((url) => url.pathname === '/login');
      assert.deepEqual(await snapshot(),updated);
      await guest.goto(primary + '/services');
      await first.getByRole('heading').waitFor();
    } finally {
      await sql.query("UPDATE booking.hotel_services SET image_url=NULL,description='Mục tổng hợp dùng để kiểm tra dịch vụ có giá.' WHERE id=$1",[fixtureCatalog]);
      await guest.unroute(image);
    }
  });
  await runCase(['H12/TC-20'], 'public real catalog delay and retry, broken/null images, keyboard and responsive layout', async () => {
    const brokenImage = 'https://catalog-image.example.test/broken.png';
    await sql.query("UPDATE booking.hotel_services SET image_url=$1 WHERE id=$2", [brokenImage,fixtureCatalog]);
    let hits = 0;
    let brokenImageRequests = 0;
    await guest.route(brokenImage, (route) => {
      brokenImageRequests += 1;
      return route.abort('failed');
    });
    const release = Promise.withResolvers();
    const catalogUrl = backend + '/api/v1/services';
    const hold = async (route) => {
      hits += 1;
      if (hits === 1) await release.promise;
      return route.continue();
    };
    await guest.route(catalogUrl,hold);
    await sql.query('ALTER TABLE booking.hotel_services RENAME TO hotel_services_unavailable_ci');
    try {
      await guest.reload({ waitUntil: 'domcontentloaded' });
      await guest.getByRole('status').getByText('Đang tải danh mục dịch vụ…').waitFor();
      const failed = guest.waitForResponse((res) => res.url() === catalogUrl && res.status() === 500);
      release.resolve();
      const response = await failed;
      assert.equal((await response.json()).error.code,'INTERNAL_ERROR');
      assert.ok(response.headers()['x-request-id']);
      await guest.getByRole('heading',{name:'Không thể tải danh mục dịch vụ',exact:true}).waitFor();
    } finally {
      release.resolve();
      await guest.unroute(catalogUrl,hold);
      await sql.query('ALTER TABLE booking.hotel_services_unavailable_ci RENAME TO hotel_services');
    }
    const retry = guest.getByRole('button', { name:'Thử lại' });
    for (let tab = 0; tab < 30 && !(await retry.evaluate((node) => node === document.activeElement)); tab += 1) {
      await guest.keyboard.press('Tab');
    }
    assert.equal(await retry.evaluate((node) => node === document.activeElement && node.matches(':focus-visible')),true);
    const retried = guest.waitForResponse((res) => res.url() === catalogUrl && res.status() === 200);
    await guest.keyboard.press('Space');
    assert.ok((await (await retried).json()).data.some((item) => item.id === fixtureCatalog && item.image_url === brokenImage));
    const firstCard = guest.locator('article').filter({ hasText:'Dịch vụ kiểm thử A' });
    const secondCard = guest.locator('article').filter({ hasText:'Dịch vụ kiểm thử B' });
    for (const width of [360,1280]) {
      await guest.setViewportSize({width,height:850});
      for (const card of [firstCard,secondCard]) {
        await card.scrollIntoViewIfNeeded();
        await card.getByText('Chưa có ảnh',{exact:true}).waitFor();
        assert.ok(await card.locator('p').textContent());
      }
      assert.equal(await pageWidth(guest),true);
    }
    assert.ok(brokenImageRequests > 0);
    await guest.setViewportSize({width:360,height:850});
    await guest.screenshot({path:join(evidence,'public-catalog.png')});
  });

  let orderId;
  async function place(booking) {
    await user.goto(primary + `/services/${fixtureCatalog}/order`);
    await chooseBooking(booking);
    await user.getByRole('button',{name:'Tiếp tục xác nhận'}).click();
    await user.getByRole('button',{name:'Xác nhận đặt',exact:true}).click();
    await user.waitForURL(/\/services\/orders\/[0-9a-f-]+$/);
    await user.getByRole('heading',{name:'Đã đặt dịch vụ'}).waitFor();
    return new URL(user.url()).pathname.split('/').at(-1);
  }
  async function chooseBooking(id) {
    const booking = user.getByLabel('Booking');
    await booking.waitFor();
    for (let page = 0; page < 5 && !(await booking.locator(`option[value="${id}"]`).count()); page += 1) {
      const more = user.getByRole('button',{name:'Tải thêm booking'});
      if (!(await more.count())) break;
      await more.click();
      await booking.waitFor();
    }
    await booking.selectOption(id);
  }
  await runCase(['003/TC-19'], 'customer follows AVAILABLE CTA, creates, reconciles and reloads own receipt on two viewports', async () => {
    await user.setViewportSize({ width: 360, height: 850 });
    let hits = 0;
    await user.route('**/api/v1/services/orders', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      hits += 1;
      const result = await route.fetch();
      if (hits === 1 && result.status() === 201) return route.fulfill({ response: result, status: 503, json: { error: { code: 'TEST_RESPONSE_LOST' } } });
      return route.fulfill({ response: result });
    });
    await user.goto(primary + '/services');
    await user.locator('a[href="/services/' + fixtureCatalog + '/order"]').click();
    await user.waitForURL((url) => url.pathname === `/services/${fixtureCatalog}/order`);
    await chooseBooking(bookings.browserOrder);
    await user.getByRole('button',{name:'Tiếp tục xác nhận'}).click();
    await user.getByRole('button',{name:'Xác nhận đặt',exact:true}).click();
    await user.getByRole('button',{name:'Gửi lại cùng yêu cầu'}).click();
    await user.waitForURL(/\/services\/orders\/[0-9a-f-]+$/);
    orderId = new URL(user.url()).pathname.split('/').at(-1);
    await user.getByRole('heading',{name:'Đã đặt dịch vụ'}).waitFor();
    assert.equal(await pageWidth(user), true);
    assert.equal(hits,2);
    const { rows: [row] } = await sql.query('SELECT count(*)::int AS n FROM booking.service_orders WHERE booking_id=$1', [bookings.browserOrder]);
    assert.equal(row.n,1);
    await user.setViewportSize({width:1280,height:850});
    await user.reload();
    await user.getByRole('heading',{name:'Đã đặt dịch vụ'}).waitFor();
    assert.equal(await pageWidth(user), true);
    await user.unroute('**/api/v1/services/orders');
  });

  if (orderId) await runCase(['004/TC-16'], 'staff lifecycle and customer tracking use real PostgreSQL on two viewports', async () => {
    await manager.goto(primary + '/services/manage');
    await manager.getByLabel('Mã đơn hoặc mã booking').fill(orderId);
    await manager.getByRole('button',{name:'Áp dụng'}).click();
    await manager.locator(`a[href="/services/manage/${orderId}"]`).click();
    for (const label of ['Tiếp nhận','Bắt đầu xử lý','Hoàn thành']) {
      await manager.getByRole('button',{name:label,exact:true}).click();
      await manager.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click();
      await manager.getByRole('dialog').waitFor({state:'hidden'});
    }
    const history = manager.locator('.service-management__history li');
    await history.nth(2).getByText('Hoàn thành',{exact:true}).waitFor();
    const { rows: [completed] } = await sql.query('SELECT status,version::int FROM booking.service_orders WHERE id=$1',[orderId]);
    assert.deepEqual(completed,{status:'COMPLETED',version:3});
    for (const width of [360,1280]) {
      await manager.setViewportSize({width,height:850});
      assert.equal(await pageWidth(manager),true);
      await user.setViewportSize({width,height:850});
      await user.goto(primary + '/services/orders');
      await user.locator(`a[href="/services/orders/${orderId}"]`).click();
      await user.getByRole('heading',{name:'Đã đặt dịch vụ',exact:true}).waitFor();
      await user.locator('.service-order__form .status-badge').filter({hasText:/^Hoàn thành$/}).waitFor();
      assert.equal(await pageWidth(user),true);
    }
    await manager.screenshot({path:join(evidence,'staff-history.png')});
  });

  if (orderId) await runCase(['005/TC-12'], 'catalog admin edits real rows and public/own screens on desktop and mobile', async () => {
    await manager.goto(primary + '/services/admin');
    await manager.getByRole('button',{name:'Thêm dịch vụ'}).click();
    let dialog = manager.getByRole('dialog');
    await dialog.getByLabel('Tên dịch vụ').fill('CI Extra Service');
    await dialog.getByLabel('Mô tả').fill('Disposable service');
    await dialog.getByLabel('Giá (VND)').fill('0');
    await dialog.getByRole('button',{name:'Lưu dịch vụ'}).click();
    await manager.getByText('Đã lưu dịch vụ.',{exact:true}).waitFor();
    let row = manager.getByRole('row').filter({hasText:'Dịch vụ kiểm thử A'});
    await row.getByRole('button',{name:'Chỉnh sửa'}).click();
    dialog = manager.getByRole('dialog');
    await dialog.getByLabel('Giá (VND)').fill('150000');
    await dialog.getByRole('button',{name:'Lưu dịch vụ'}).click();
    await manager.getByText('Đã lưu dịch vụ.',{exact:true}).waitFor();
    const newOrder = await place(bookings.browserNew);
    const snapshot = await sql.query('SELECT id,unit_price FROM booking.service_orders WHERE id = ANY($1::uuid[])', [[orderId,newOrder]]);
    assert.equal(snapshot.rows.find((item) => item.id === orderId).unit_price,120000);
    assert.equal(snapshot.rows.find((item) => item.id === newOrder).unit_price,150000);
    row = manager.getByRole('row').filter({hasText:'Dịch vụ kiểm thử A'});
    await row.getByRole('button',{name:'Chỉnh sửa'}).click();
    dialog = manager.getByRole('dialog');
    await dialog.getByLabel('Trạng thái').selectOption('UNAVAILABLE');
    await dialog.getByRole('button',{name:'Lưu dịch vụ'}).click();
    await dialog.getByRole('button',{name:'Xác nhận trạng thái'}).click();
    await manager.getByText('Đã lưu dịch vụ.',{exact:true}).waitFor();
    await guest.reload();
    const publicCard = guest.locator('article').filter({hasText:'Dịch vụ kiểm thử A'});
    await publicCard.getByText('Tạm không khả dụng',{exact:true}).waitFor();
    assert.equal(await publicCard.getByRole('link',{name:'Đặt dịch vụ'}).count(),0);
    for (const width of [360,1280]) {
      await manager.setViewportSize({width,height:850});
      assert.equal(await pageWidth(manager),true);
    }
    await manager.screenshot({path:join(evidence,'catalog-admin.png')});
  });
  await runCase(['006/TC-07'], 'customer and staff read billing with true room payment, retry, reload and service snapshot', async () => {
    assert.ok(orderId, 'Prior order flow must create the browser fixture');
    const booking = bookings.browserOrder;
    const amount = (page, field, value) => page.locator(`[data-billing="${field}"]`)
      .filter({hasText:new RegExp('^' + new Intl.NumberFormat('vi-VN').format(value).replaceAll('.', '\\.') + '\\s*₫$')}).waitFor();
    const open = () => user.getByRole('button',{name:'Xem tổng kết chi phí',exact:true}).click();
    await user.setViewportSize({width:360,height:850});
    await payPage(user,booking);
    await open();
    await amount(user,'total-charge',220000);
    await amount(user,'total-paid',0);
    await amount(user,'service-due',120000);
    assert.equal(await pageWidth(user),true);

    await payButton(user).click();
    await present(user,'Đã thanh toán');
    await amount(user,'total-paid',100000);
    await amount(user,'total-due',120000);
    const committed = await rows(booking);
    assert.equal(committed.length,1);
    assert.equal(committed[0].amount,100000);
    assert.equal(committed[0].status,'SUCCEEDED');
    await user.screenshot({path:join(evidence,'billing-customer-mobile.png')});

    const endpoint = backend + `/api/v1/payments/bookings/${booking}/summary`;
    await user.setViewportSize({width:1280,height:850});
    await user.reload();
    await present(user,'Đã thanh toán');
    const refreshPayment = payButton(user,'Kiểm tra trạng thái');
    await refreshPayment.locator('xpath=self::button[not(@disabled)]').waitFor();
    const error = user.getByRole('alert').filter({hasText:'Không thể tải tổng kết chi phí'});
    await sql.query('ALTER TABLE booking.service_orders RENAME TO service_orders_unavailable_ci');
    try {
      const failed = user.waitForResponse((response) => response.url() === endpoint && response.status() === 500);
      await open();
      assert.equal((await (await failed).json()).error.code,'INTERNAL_ERROR');
      await error.waitFor();
    } finally {
      await sql.query('ALTER TABLE booking.service_orders_unavailable_ci RENAME TO service_orders');
    }
    await error.getByRole('button',{name:'Thử lại'}).click();
    await amount(user,'room-paid',100000);
    await amount(user,'service-due',120000);
    assert.equal(await pageWidth(user),true);
    assert.deepEqual(await rows(booking),committed);

    await manager.goto(primary + `/services/manage/${orderId}`);
    await manager.getByRole('link',{name:'Xem tổng kết chi phí',exact:true}).click();
    await manager.getByRole('heading',{name:'Tổng kết chi phí booking',exact:true}).waitFor();
    for (const width of [1280,360]) {
      await manager.setViewportSize({width,height:850});
      await amount(manager,'total-charge',220000);
      await amount(manager,'total-paid',100000);
      await amount(manager,'total-due',120000);
      assert.equal(await pageWidth(manager),true);
    }
    await manager.screenshot({path:join(evidence,'billing-staff-mobile.png')});
    assert.deepEqual(await rows(booking),committed);
  });
  await verifyMembershipBrowser({ user, manager, sql, primary, backend, pageWidth, customer });
  await verifyLoyaltyBrowser({
    browser, manager, login, sql, primary, backend, pageWidth, customer, other, bookings, payPage, payButton, present,
  });
  await verifyTierBrowser({browser,manager,login,primary,backend,sql,bookings,tierCustomer,payPage,payButton,present,pageWidth});
  await verifyRefundBrowser({browser,manager,login,primary,backend,sql,bookings,refundCustomer,payPage,payButton,present,pageWidth});
  await verifyInvoiceBrowser({browser,manager,login,primary,backend,sql,invoiceCustomer,invoiceRoom,payButton,present,pageWidth});
  await verifyPromotionBrowser({browser,manager,login,primary,backend,sql,promotionCustomer,promotionRoom,payButton,present,pageWidth});
  await verifyRevenueBrowser({ browser, login, primary, sql, pageWidth });
  if (process.env.COMMERCE_TRACK === 'candidate') {
    await verifyIntegrationBrowser({ browser, login, primary, backend, sql, credentials, pageWidth });
  }
} finally {
  await browser?.close();
  for (const child of services) child.kill();
  await sql.end();
}
