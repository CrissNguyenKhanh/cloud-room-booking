import assert from 'node:assert/strict';
import { join } from 'node:path';
import { evidence, runCase } from './support.mjs';

export async function verifyRefundBrowser({browser,manager,login,primary,backend,sql,bookings,refundCustomer,payPage,payButton,present,pageWidth}) {
  await runCase(['010/TC-05'],'real payment and Admin refund with lost response/reload, billing, reversal and tier downgrade in Chromium', async () => {
    const customer = await browser.newPage({viewport:{width:360,height:850}});
    customer.setDefaultTimeout(9000);
    const booking = bookings.refundFull;
    const profile = primary + '/membership';
    const loyalty = () => customer.getByRole('region',{name:'Điểm tích lũy'});
    const tier = (name) => customer.getByRole('heading',{name:'Hạng '+name,exact:true}).waitFor();
    try {
      await login(customer,'refund@example.test');
      await customer.goto(profile);
      await customer.getByRole('button',{name:'Tham gia chương trình',exact:true}).click();
      await customer.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click();
      await tier('Standard');
      await payPage(customer,booking);
      const paid = customer.waitForResponse((res) => res.url()===backend+`/api/v1/bookings/${booking}/payments`
        && res.request().method()==='POST');
      await payButton(customer).click();
      const response = await paid;
      assert.equal(response.status(),201);
      const original = (await response.json()).data;
      assert.equal(original.status,'SUCCEEDED');
      await present(customer,'Đã thanh toán');
      await customer.goto(profile);
      await tier('Silver');
      await loyalty().getByText('+100 điểm',{exact:true}).waitFor();

      await manager.setViewportSize({width:1280,height:850});
      const staff = primary + '/payments/refunds?booking_id=' + booking;
      await manager.goto(staff);
      await manager.getByText('Đủ điều kiện hoàn tiền toàn phần.',{exact:true}).waitFor();
      const endpoint = backend + '/api/v1/refunds/staff/payments/' + original.id;
      const keys = [];
      await manager.route(endpoint, async (route) => {
        if (route.request().method()!=='POST') return route.continue();
        keys.push((await route.request().allHeaders())['idempotency-key']);
        const result = await route.fetch();
        if (keys.length===1 && result.status()===201) {
          return route.fulfill({ response:result,status:503,json:{ error:{ code:'TEST_RESPONSE_LOST' } } });
        }
        return route.fulfill({ response:result });
      });
      try {
        await manager.getByRole('button',{name:'Hoàn tiền',exact:true}).click();
        const dialog = manager.getByRole('dialog',{name:'Xác nhận hoàn tiền MOCK'});
        await dialog.getByLabel('Lý do hoàn tiền',{exact:true}).fill('Kiểm thử hoàn tiền toàn phần');
        await dialog.getByRole('button',{name:'Hoàn tiền và hủy booking',exact:true}).click();
        await manager.getByRole('alert').filter({hasText:'Máy chủ'}).waitFor();
        await manager.reload();
        await manager.getByRole('button',{name:'Gửi lại cùng yêu cầu',exact:true}).click();
        await manager.getByRole('status').filter({hasText:'Đã hoàn tiền MOCK'}).waitFor();
        assert.equal(keys.length,2);
        assert.equal(keys[0],keys[1]);
        await manager.getByRole('region',{name:'Lịch sử hoàn tiền'}).waitFor();
      } finally { await manager.unroute(endpoint); }

      for (const width of [360,1280]) {
        await manager.setViewportSize({width,height:850});
        assert.equal(await pageWidth(manager),true);
      }
      await manager.screenshot({path:join(evidence,'refund-staff-desktop.png'),fullPage:true});
      await customer.goto(primary + '/booking/success/' + booking);
      await customer.getByRole('heading',{name:'Đặt phòng đã được hủy.'}).waitFor();
      await customer.getByRole('heading',{name:'Đã hoàn tiền MOCK'}).waitFor();
      await customer.getByRole('heading',{name:'Thanh toán gốc',exact:true}).waitFor();
      await customer.getByText('Thanh toán MOCK gốc đã thành công.',{exact:true}).waitFor();
      await customer.getByRole('button',{name:'Xem tổng kết chi phí',exact:true}).click();
      for (const [field,value] of [['room-gross',1000000],['room-refunded',1000000],['room-paid',0],['total-due',0]]) {
        const amount = new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(value);
        await customer.locator(`[data-billing="${field}"]`).filter({hasText:amount}).waitFor();
      }
      assert.equal(await pageWidth(customer),true);
      await customer.evaluate(() => window.scrollTo(0,0));
      await customer.screenshot({path:join(evidence,'refund-customer-billing-mobile.png'),fullPage:true});
      await customer.goto(profile);
      await tier('Standard');
      await loyalty().getByText('Thu hồi do hoàn tiền MOCK',{exact:false}).waitFor();
      await loyalty().getByText('-100 điểm',{exact:true}).waitFor();
      await loyalty().getByText('+100 điểm',{exact:true}).waitFor();
      await loyalty().getByRole('button',{name:'Cập nhật điểm',exact:true}).click();
      await tier('Standard');
      for (const width of [1280,360]) {
        await customer.setViewportSize({width,height:850});
        assert.equal(await pageWidth(customer),true);
      }
      await customer.evaluate(() => window.scrollTo(0,0));
      await customer.screenshot({path:join(evidence,'refund-customer-tier-mobile.png'),fullPage:true});
      const {rows:[data]} = await sql.query(`SELECT b.status AS booking,p.status,p.amount::text,
        (SELECT count(*)::int FROM booking.refunds WHERE payment_id=p.id) AS refunds,
        (SELECT sum(points_delta)::text FROM booking.loyalty_point_transactions t
          JOIN booking.memberships m ON m.id=t.membership_id WHERE m.user_id=$2) AS balance,
        (SELECT sum(points_delta)::text FROM booking.loyalty_point_transactions WHERE source_payment_id=p.id
          AND transaction_type='EARN') AS lifetime
        FROM booking.bookings b JOIN booking.payments p ON p.booking_id=b.id WHERE p.id=$1`,[original.id,refundCustomer]);
      assert.deepEqual(data,{booking:'CANCELLED',status:'SUCCEEDED',amount:'1000000',refunds:1,balance:'0',lifetime:'100'});
    } finally { await customer.close(); }
  });
}
