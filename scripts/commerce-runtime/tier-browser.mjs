import assert from 'node:assert/strict';
import { join } from 'node:path';
import { evidence,runCase } from './support.mjs';

export async function verifyTierBrowser({browser,manager,login,primary,backend,sql,bookings,tierCustomer,payPage,payButton,present,pageWidth}) {
  const profile = primary+'/membership';
  const tierRegion = (page)=>page.getByRole('region',{name:'Hạng thành viên',exact:true});
  const perksRegion = (page)=>page.getByRole('region',{name:'Quyền lợi thành viên',exact:true});
  const loyalty = (page)=>page.getByRole('region',{name:'Điểm tích lũy',exact:true});
  const readTier = (page,label)=>tierRegion(page).getByRole('heading',{name:'Hạng '+label,exact:true}).waitFor();
  const member = () => sql.query('SELECT id,status FROM booking.memberships WHERE user_id=$1',[tierCustomer]).then(({rows})=>rows[0]);
  const ledger = () => sql.query(`SELECT t.points_delta::int
    FROM booking.loyalty_point_transactions t JOIN booking.memberships m ON m.id=t.membership_id
    WHERE m.user_id=$1 ORDER BY t.created_at,t.id`,[tierCustomer]).then(({rows})=>rows.map(({points_delta})=>points_delta));
  const action = async (page,name)=>{
    await page.getByRole('button',{name,exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click();
  };
  async function checkWidths(page) {
    for (const width of [360,1280]) {
      await page.setViewportSize({width,height:850});
      assert.equal(await pageWidth(page),true);
    }
  }

  await runCase(['009/TC-04'],'real member moves Standard to Platinum through room payments; replay, pause and reload preserve state',async ()=>{
    const page = await browser.newPage({viewport:{width:360,height:850}});
    page.setDefaultTimeout(9000);
    try {
      await login(page,'tier@example.test');
      await page.goto(profile);
      await page.getByText('Bạn chưa tham gia chương trình thành viên CloudStay.',{exact:true}).waitFor();
      await action(page,'Tham gia chương trình');
      await readTier(page,'Standard');
      await loyalty(page).getByText('Chưa có giao dịch điểm',{exact:true}).waitFor();
      assert.equal(await tierRegion(page).getByRole('progressbar').getAttribute('value'),'0');
      const initial = await member();
      const pay = async (id,label)=>{
        await payPage(page,id);
        const url = backend+`/api/v1/bookings/${id}/payments`;
        const promise = page.waitForResponse((res)=>res.url()===url && res.request().method()==='POST');
        await payButton(page).click();
        const payment = await promise;
        assert.equal(payment.status(),201);
        await present(page,label);
        return {payment,url};
      };
      const {payment,url} = await pay(bookings.tierSilver,'Đã thanh toán');
      const headers = await payment.request().allHeaders();
      const replay = await page.request.post(url,{
        headers:{authorization:headers.authorization,'Idempotency-Key':headers['idempotency-key']},data:{provider:'MOCK'},
      });
      assert.equal(replay.status(),200);
      assert.equal(replay.headers()['idempotency-replayed'],'true');
      assert.equal((await replay.json()).data.id,(await payment.json()).data.id);
      await page.goto(profile);
      await readTier(page,'Silver');
      assert.deepEqual(await ledger(),[100]);
      await pay(bookings.tierFailure,'Thanh toán thất bại');
      await page.goto(profile);
      await readTier(page,'Silver');
      assert.deepEqual(await ledger(),[100]);
      await pay(bookings.tierGold,'Đã thanh toán');
      await page.goto(profile);
      await readTier(page,'Gold');
      await pay(bookings.tierPlatinum,'Đã thanh toán');
      await page.goto(profile);
      await readTier(page,'Platinum');
      await tierRegion(page).getByText('Đã đạt hạng cao nhất',{exact:true}).waitFor();
      assert.deepEqual(await ledger(),[100,200,300]);

      await action(page,'Tạm dừng tham gia');
      await perksRegion(page).getByText('Quyền lợi đang tạm ngưng.',{exact:true}).waitFor();
      await readTier(page,'Platinum');
      await loyalty(page).getByText('+300 điểm',{exact:true}).waitFor();
      assert.deepEqual(await member(),{...initial,status:'INACTIVE'});
      await action(page,'Kích hoạt lại');
      await perksRegion(page).getByText('Có thể sử dụng',{exact:true}).waitFor();
      assert.deepEqual(await member(),initial);
      await page.reload();
      await readTier(page,'Platinum');
      await loyalty(page).getByRole('button',{name:'Cập nhật điểm',exact:true}).click();
      await readTier(page,'Platinum');
      assert.deepEqual(await ledger(),[100,200,300]);
      await checkWidths(page);
      await page.setViewportSize({width:360,height:850});
      await page.screenshot({path:join(evidence,'tier-customer-mobile.png'),fullPage:true});
    } finally { await page.close(); }
  });

  await runCase(['009/TC-05'],'Admin detail reads server policy, benefit states and retries a real PostgreSQL error',async ()=>{
    const {id} = await member();
    const path = `/membership/manage/${id}`;
    const url = backend+'/api/v1'+path+'/loyalty';
    await manager.setViewportSize({width:1280,height:850});
    await sql.query('ALTER TABLE booking.loyalty_point_transactions RENAME TO loyalty_point_transactions_unavailable_ci');
    try {
      const failed = manager.waitForResponse((res)=>res.url().startsWith(url+'?') && res.status()===500);
      await manager.goto(primary+path);
      assert.equal((await (await failed).json()).error.code,'INTERNAL_ERROR');
      await loyalty(manager).getByRole('alert').getByRole('button',{name:'Thử lại'}).waitFor();
    } finally {
      await sql.query('ALTER TABLE booking.loyalty_point_transactions_unavailable_ci RENAME TO loyalty_point_transactions');
    }
    await loyalty(manager).getByRole('alert').getByRole('button',{name:'Thử lại'}).click();
    await readTier(manager,'Platinum');
    await perksRegion(manager).getByText('Dự kiến',{exact:true}).waitFor();
    for (const dependency of ['Promotions','Vouchers','Hotel Operations']) {
      await perksRegion(manager).getByText('Chờ tích hợp · '+dependency,{exact:true}).waitFor();
    }
    const catalog = manager.getByRole('region',{name:'So sánh các hạng'});
    assert.equal(await catalog.getByRole('listitem').count(),4);
    assert.deepEqual(await loyalty(manager).getByRole('button').allTextContents(),['Cập nhật điểm']);
    await checkWidths(manager);
    await manager.screenshot({path:join(evidence,'tier-staff-desktop.png'),fullPage:true});
  });
}
