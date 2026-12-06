import assert from 'node:assert/strict';
import { join } from 'node:path';
import { evidence, runCase } from './support.mjs';

export async function verifyLoyaltyBrowser({
  browser, manager, login, sql, primary, backend, pageWidth, customer, other, bookings, payPage, payButton, present,
}) {
  const profilePath = primary + '/membership';
  const ledger = () => sql.query(`
    SELECT t.points_delta::text, p.booking_id FROM booking.loyalty_point_transactions t
    JOIN booking.payments p ON p.id=t.source_payment_id
    JOIN booking.memberships m ON m.id=t.membership_id WHERE m.user_id=$1
    ORDER BY t.created_at,t.id
  `,[other]).then(({rows}) => rows);
  const memberId = (user) => sql.query('SELECT id FROM booking.memberships WHERE user_id=$1',[user]).then(({rows}) => rows[0].id);
  const panel = (page) => page.getByRole('region',{name:'Điểm tích lũy',exact:true});
  async function totals(page, expected) {
    const points = panel(page).locator('dd');
    await points.nth(0).filter({hasText:new RegExp('^' + expected + '$')}).waitFor();
    assert.equal((await points.nth(1).textContent()).trim(),String(expected));
  }
  const confirm = async (page, action) => {
    await page.getByRole('button',{name:action,exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click();
  };

  await runCase(['008/TC-09'], 'customer enrolls, pays, reloads, replays, fails, pauses and earns after reactivation', async () => {
    const user = await browser.newPage({viewport:{width:360,height:850}});
    user.setDefaultTimeout(9000);
    try {
      await login(user,'other@example.test');
      await user.goto(profilePath);
      await confirm(user,'Tham gia chương trình');
      await panel(user).getByText('Chưa có giao dịch điểm',{exact:true}).waitFor();
      await totals(user,0);

      const pay = async (id, label) => {
        await payPage(user,id);
        const url = backend + `/api/v1/bookings/${id}/payments`;
        const submitted = user.waitForResponse((response) => response.url() === url && response.request().method() === 'POST');
        await payButton(user).click();
        const response = await submitted;
        assert.equal(response.status(),201);
        await present(user,label);
        return {url,response};
      };
      const paid = await pay(bookings.loyaltySuccess,'Đã thanh toán');
      const headers = await paid.response.request().allHeaders();
      const repeat = await user.request.post(paid.url,{
        headers:{authorization:headers.authorization,'Idempotency-Key':headers['idempotency-key']},data:{provider:'MOCK'},
      });
      assert.equal(repeat.status(),200);
      assert.equal(repeat.headers()['idempotency-replayed'],'true');
      assert.equal((await repeat.json()).data.id,(await paid.response.json()).data.id);
      await user.goto(profilePath);
      await totals(user,2);
      await user.reload();
      await totals(user,2);
      await panel(user).getByRole('button',{name:'Cập nhật điểm',exact:true}).click();
      await totals(user,2);
      assert.deepEqual(await ledger(),[{points_delta:'2',booking_id:bookings.loyaltySuccess}]);
      assert.equal(await pageWidth(user),true);

      await pay(bookings.loyaltyFailure,'Thanh toán thất bại');
      await user.goto(profilePath);
      await totals(user,2);
      await confirm(user,'Tạm dừng tham gia');
      await user.getByRole('region',{name:'Thẻ thành viên'}).getByText('Đã tạm dừng',{exact:true}).waitFor();
      await pay(bookings.loyaltyInactive,'Đã thanh toán');
      await user.goto(profilePath);
      await totals(user,2);
      await confirm(user,'Kích hoạt lại');
      await user.getByRole('region',{name:'Thẻ thành viên'}).getByText('Đang tham gia',{exact:true}).waitFor();
      await pay(bookings.loyaltyResumed,'Đã thanh toán');
      await user.goto(profilePath);
      await totals(user,6);
      await panel(user).getByText('+4 điểm',{exact:true}).waitFor();
      await panel(user).getByText('+2 điểm',{exact:true}).waitFor();
      assert.deepEqual(await ledger(),[
        {points_delta:'2',booking_id:bookings.loyaltySuccess},
        {points_delta:'4',booking_id:bookings.loyaltyResumed},
      ]);
      await user.screenshot({path:join(evidence,'loyalty-customer-mobile.png')});
      await user.setViewportSize({width:1280,height:850});
      await user.reload();
      await totals(user,6);
      assert.equal(await pageWidth(user),true);
    } finally { await user.close(); }
  });

  await runCase(['008/TC-10'], 'authenticated Admin sees empty and earned history and retries a real PostgreSQL read error', async () => {
    const emptyMember = await memberId(customer);
    const actualMember = await memberId(other);
    const path = `/membership/manage/${actualMember}`;
    await manager.setViewportSize({width:1280,height:850});
    await manager.goto(primary + `/membership/manage/${emptyMember}`);
    await panel(manager).getByText('Chưa có giao dịch điểm',{exact:true}).waitFor();
    await totals(manager,0);

    await sql.query('ALTER TABLE booking.loyalty_point_transactions RENAME TO loyalty_point_transactions_unavailable_ci');
    try {
      const failed = manager.waitForResponse((response) =>
        response.url().startsWith(backend + '/api/v1' + path + '/loyalty?') && response.status() === 500);
      await manager.goto(primary + path);
      assert.equal((await (await failed).json()).error.code,'INTERNAL_ERROR');
      await panel(manager).getByRole('alert').getByRole('button',{name:'Thử lại'}).waitFor();
    } finally {
      await sql.query('ALTER TABLE booking.loyalty_point_transactions_unavailable_ci RENAME TO loyalty_point_transactions');
    }
    await panel(manager).getByRole('alert').getByRole('button',{name:'Thử lại'}).click();
    for (const width of [1280,360]) {
      await manager.setViewportSize({width,height:850});
      await totals(manager,6);
      await panel(manager).getByText('+2 điểm',{exact:true}).waitFor();
      await panel(manager).getByText('+4 điểm',{exact:true}).waitFor();
      assert.equal(await pageWidth(manager),true);
    }
    assert.deepEqual(await panel(manager).getByRole('button').allTextContents(),['Cập nhật điểm']);
    await manager.screenshot({path:join(evidence,'loyalty-staff-mobile.png')});
  });
}
