import assert from 'node:assert/strict';
import { join } from 'node:path';
import { evidence, runCase } from './support.mjs';

export async function verifyMembershipBrowser({ user, manager, sql, primary, backend, pageWidth, customer }) {
  const own = primary + '/membership';
  const staff = own + '/manage';
  const ownApi = backend + '/api/v1/membership/me';
  let enrolled;

  const choose = async (page, label) => {
    await page.getByRole('button',{name:label, exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click();
  };
  const card = (page) => page.getByRole('region',{name:'Thẻ thành viên'});
  const record = () => sql.query(`
    SELECT membership_code, joined_at, status, version FROM booking.memberships WHERE user_id=$1
  `, [customer]).then(({rows}) => rows[0]);
  const emitError = async (page, url, action) => {
    await sql.query('ALTER TABLE booking.memberships RENAME TO memberships_unavailable_ci');
    try {
      const failed = page.waitForResponse((reply) => reply.url() === url && reply.status() === 500);
      await action();
      const response = await failed;
      assert.equal((await response.json()).error.code,'INTERNAL_ERROR');
      assert.ok(response.headers()['x-request-id']);
      await page.getByRole('alert').getByRole('button',{name:'Thử lại',exact:true}).waitFor();
    } finally { await sql.query('ALTER TABLE booking.memberships_unavailable_ci RENAME TO memberships'); }
    await page.getByRole('alert').getByRole('button',{name:'Thử lại',exact:true}).click();
  };

  await runCase(['007/TC-07'], 'customer real opt-in, retry, reversible membership and layout without new payment or order', async () => {
    await user.goto(staff);
    await user.getByRole('heading',{name:'Không có quyền',exact:true}).waitFor();
    await user.setViewportSize({width:360,height:850});
    const siblingCounts = () => sql.query(`SELECT
      (SELECT count(*)::int FROM booking.payments) AS payments,
      (SELECT count(*)::int FROM booking.service_orders) AS orders,
      (SELECT count(*)::int FROM booking.outbox_events) AS outbox
    `).then(({rows}) => rows[0]);
    const before = await siblingCounts();
    await emitError(user,ownApi,() => user.goto(own));
    const enroll = user.getByRole('button',{name:'Tham gia chương trình',exact:true});
    await enroll.click();
    assert.equal(await record(),undefined);
    await user.getByRole('dialog').getByRole('button',{name:'Quay lại',exact:true}).click();
    assert.equal(await record(),undefined);
    await choose(user,'Tham gia chương trình');
    await card(user).getByText('Đang tham gia',{exact:true}).waitFor();
    enrolled = await record();
    assert.equal(enrolled.status,'ACTIVE');
    assert.equal(enrolled.version,0);
    await card(user).getByText(enrolled.membership_code,{exact:true}).waitFor();
    assert.equal(await pageWidth(user),true);
    await user.screenshot({path:join(evidence,'membership-customer-mobile.png')});
    await choose(user,'Tạm dừng tham gia');
    await card(user).getByText('Đã tạm dừng',{exact:true}).waitFor();
    await user.setViewportSize({width:1280,height:850});
    await user.reload();
    await card(user).getByText('Đã tạm dừng',{exact:true}).waitFor();
    assert.equal(await pageWidth(user),true);
    await choose(user,'Kích hoạt lại');
    await card(user).getByText('Đang tham gia',{exact:true}).waitFor();
    const current = await record();
    assert.deepEqual(current,{...enrolled,version:2});
    assert.deepEqual(await siblingCounts(),before);
  });

  await runCase(['007/TC-08'], 'administrator real staff lookup, filtering, empty, error retry and detail on both viewports', async () => {
    assert.ok(enrolled);
    const endpoint = backend + '/api/v1/membership/manage?page=1&limit=20';
    await manager.setViewportSize({width:1280,height:850});
    await emitError(manager,endpoint,() => manager.goto(staff));
    const filter = async (q, status) => {
      const controls = manager.locator('form.service-management__filters');
      await controls.getByLabel('Mã thành viên',{exact:true}).fill(q);
      await controls.getByRole('combobox').selectOption(status);
      const filtered = manager.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.origin === backend && url.pathname === '/api/v1/membership/manage'
          && url.searchParams.get('q') === q && url.searchParams.get('status') === status && response.status() === 200;
      });
      await controls.getByRole('button',{name:'Áp dụng',exact:true}).click();
      return (await filtered).json();
    };
    assert.deepEqual((await filter('CS-NOT-FOUND','ACTIVE')).data,[]);
    await manager.getByRole('heading',{name:'Chưa có thành viên phù hợp',exact:true}).waitFor();
    assert.deepEqual((await filter(enrolled.membership_code.toLowerCase(),'INACTIVE')).data,[]);
    await manager.getByRole('heading',{name:'Chưa có thành viên phù hợp',exact:true}).waitFor();
    assert.deepEqual((await filter(enrolled.membership_code.toLowerCase(),'ACTIVE')).data.map((item) => item.membership_code),
      [enrolled.membership_code]);
    const row = manager.getByRole('row').filter({hasText:enrolled.membership_code});
    await row.getByText('Đang tham gia',{exact:true}).waitFor();
    assert.equal(await pageWidth(manager),true);
    await manager.setViewportSize({width:360,height:850});
    assert.equal(await pageWidth(manager),true);
    await row.getByRole('link',{name:'Xem hồ sơ',exact:true}).click();
    await manager.getByRole('heading',{name:'Chi tiết thành viên',exact:true}).waitFor();
    await card(manager).getByText(enrolled.membership_code,{exact:true}).waitFor();
    assert.equal(await pageWidth(manager),true);
    assert.equal(await manager.getByRole('button',{name:'Tạm dừng tham gia',exact:true}).count(),0);
    assert.deepEqual(await record(),{...enrolled,version:2});
    await manager.screenshot({path:join(evidence,'membership-staff-mobile.png')});
  });
}
