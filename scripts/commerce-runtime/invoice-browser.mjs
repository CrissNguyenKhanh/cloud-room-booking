import assert from 'node:assert/strict';
import { join } from 'node:path';
import { evidence, runCase } from './support.mjs';

const future = (days) => new Date(Date.now()+days*86_400_000).toISOString().slice(0,10);

export async function verifyInvoiceBrowser({browser,manager,login,primary,backend,sql,invoiceCustomer,invoiceRoom,payButton,present,pageWidth}) {
  await runCase(['011/TC-05'],'live booking, payment, staff issue with retry, customer print, refund adjustment and billing',async ()=>{
    const customer=await browser.newPage({viewport:{width:360,height:850}});
    customer.setDefaultTimeout(10000);
    try {
      await login(customer,'invoice@example.test');
      await customer.goto(primary+'/membership');
      await customer.getByRole('button',{name:'Tham gia chương trình',exact:true}).click();
      await customer.getByRole('dialog').getByRole('button',{name:'Xác nhận',exact:true}).click();
      await customer.getByRole('heading',{name:'Hạng Standard',exact:true}).waitFor();
      const checkIn=future(7), checkOut=future(8);
      await customer.goto(primary+`/checkout/${invoiceRoom}?checkIn=${checkIn}&checkOut=${checkOut}&guests=1`);
      await customer.getByRole('checkbox',{name:/Tôi xác nhận ngày lưu trú/}).check();
      await customer.getByRole('button',{name:/Xác nhận đặt phòng/}).click();
      await customer.waitForURL((url)=>url.pathname.startsWith('/booking/success/'));
      const booking=customer.url().split('/').at(-1);
      const paid=customer.waitForResponse((res)=>res.url()===backend+`/api/v1/bookings/${booking}/payments`
        && res.request().method()==='POST');
      await payButton(customer).click();
      const payment=(await (await paid).json()).data;
      assert.equal(payment.status,'SUCCEEDED');
      assert.equal(payment.amount,1000000);
      await present(customer,'Đã thanh toán');
      await customer.getByRole('link',{name:'Xem chứng từ',exact:true}).click();
      await customer.getByText('Chưa có chứng từ đã phát hành',{exact:true}).waitFor();
      await customer.reload();
      await customer.getByText('Chưa có chứng từ đã phát hành',{exact:true}).waitFor();

      await manager.setViewportSize({width:1280,height:850});
      await manager.goto(primary+'/invoices/staff');
      await manager.getByLabel('Mã booking, payment hoặc chứng từ').fill(payment.id);
      const matching = manager.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === '/api/v1/invoices/staff/payments' && url.searchParams.get('q') === payment.id;
      });
      await manager.getByRole('button',{name:'Tìm giao dịch',exact:true}).click();
      const searched = await matching;
      assert.equal(searched.status(),200);
      const { data:[candidate] } = await searched.json();
      assert.equal(candidate.payment_id,payment.id);
      const row = manager.getByRole('article').filter({
        has:manager.getByRole('heading',{name:'Booking '+candidate.booking_code,exact:true}),
      });
      await row.getByRole('button',{name:'Xem trước và phát hành',exact:true}).click();
      const dialog=manager.getByRole('dialog',{name:'Xác nhận phát hành',exact:true});
      await dialog.waitFor();
      await manager.screenshot({path:join(evidence,'invoice-staff-issuance.png'),fullPage:true});

      const endpoint=backend+`/api/v1/invoices/staff/payments/${payment.id}`;
      const postStatuses=[];
      await manager.route(endpoint,async (route)=>{
        if (route.request().method()!=='POST') return route.continue();
        const response=await route.fetch();
        postStatuses.push(response.status());
        if (postStatuses.length===1 && response.status()===201) {
          return route.fulfill({response,status:503,json:{error:{code:'TEST_RESPONSE_LOST'}}});
        }
        return route.fulfill({response});
      });
      try {
        await dialog.getByRole('button',{name:'Phát hành chứng từ',exact:true}).click();
        await manager.getByRole('button',{name:'Gửi lại cùng yêu cầu',exact:true}).click();
        await manager.getByRole('link',{name:'Mở chứng từ vừa phát hành',exact:true}).waitFor();
        assert.deepEqual(postStatuses,[201,200]);
      } finally { await manager.unroute(endpoint); }

      const stored=()=>sql.query(`SELECT to_jsonb(i) AS document FROM booking.invoices i
        WHERE payment_id=$1 AND document_type='ROOM_PAYMENT'`,[payment.id]).then(({rows})=>rows[0].document);
      const doc=await stored();
      assert.equal(doc.amount,1000000);
      await customer.reload();
      await customer.getByRole('link',{name:doc.invoice_number,exact:true}).click();
      await customer.getByRole('heading',{name:'Chứng từ tiền phòng',exact:true}).waitFor();
      const sheet=customer.getByRole('article',{name:'Chứng từ CloudStay'});
      await sheet.getByText(doc.invoice_number,{exact:true}).waitFor();
      for (const width of [360,1280]) {
        await customer.setViewportSize({width,height:850});
        assert.equal(await pageWidth(customer),true);
        for (const cell of await sheet.locator('.invoice-amounts td').all()) {
          const lines = await cell.evaluate((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getClientRects().length;
          });
          assert.equal(lines,1,'A displayed VND amount must stay on one line');
        }
      }
      await customer.setViewportSize({width:360,height:850});
      await customer.screenshot({path:join(evidence,'invoice-customer-mobile.png'),fullPage:true});
      await customer.evaluate(()=>{ window.print=()=>{ document.documentElement.dataset.invoicePrint='requested'; }; });
      await customer.getByRole('button',{name:'In / lưu PDF',exact:true}).click();
      assert.equal(await customer.locator('html').getAttribute('data-invoice-print'),'requested');
      await customer.setViewportSize({width:900,height:900});
      await customer.emulateMedia({media:'print'});
      try {
        assert.equal(await customer.getByRole('button',{name:'In / lưu PDF'}).isVisible(),false);
        assert.equal(await customer.locator('.app-shell > header').isVisible(),false);
        assert.equal(await sheet.isVisible(),true);
        await sheet.getByText('Chứng từ nội bộ MOCK',{exact:false}).waitFor();
        const pdf=await customer.pdf({format:'A4',margin:{top:'12mm',bottom:'12mm',left:'12mm',right:'12mm'}});
        assert.match(pdf.subarray(0,8).toString(),/^%PDF-/);
        assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)??[]).length,1);
        await sheet.screenshot({path:join(evidence,'invoice-print-preview.png')});
      } finally { await customer.emulateMedia({media:'screen'}); }

      await manager.goto(primary+`/payments/refunds?booking_id=${booking}`);
      await manager.getByRole('button',{name:'Hoàn tiền',exact:true}).click();
      const refundDialog=manager.getByRole('dialog',{name:'Xác nhận hoàn tiền MOCK'});
      await refundDialog.getByLabel('Lý do hoàn tiền',{exact:true}).fill('Kiểm thử chứng từ điều chỉnh');
      await refundDialog.getByRole('button',{name:'Hoàn tiền và hủy booking',exact:true}).click();
      await manager.getByRole('region',{name:'Lịch sử hoàn tiền'}).waitFor();
      assert.deepEqual(await stored(),doc);

      await customer.setViewportSize({width:360,height:850});
      await customer.reload();
      await customer.getByRole('heading',{name:'Chứng từ tiền phòng',exact:true}).waitFor();
      const credit=(await sql.query(`SELECT invoice_number FROM booking.invoices WHERE reference_id=$1`,[doc.id])).rows[0];
      await sheet.getByRole('link',{name:credit.invoice_number,exact:true}).click();
      await customer.getByRole('heading',{name:'Chứng từ điều chỉnh',exact:true}).waitFor();
      await customer.getByRole('region',{name:'Đối chiếu hiện tại'}).getByText('Thực thu',{exact:true}).waitFor();
      assert.equal(await pageWidth(customer),true);
      await customer.screenshot({path:join(evidence,'invoice-adjustment-mobile.png'),fullPage:true});
      await customer.emulateMedia({media:'print'});
      try {
        await sheet.getByText('Mã giao dịch hoàn',{exact:true}).waitFor();
        await sheet.locator('.invoice-print-only').filter({hasText:doc.invoice_number}).waitFor();
        assert.equal(await customer.getByRole('region',{name:'Đối chiếu hiện tại'}).isVisible(),false);
      } finally { await customer.emulateMedia({media:'screen'}); }
      await customer.getByRole('link',{name:'Xem booking và tổng kết chi phí',exact:true}).click();
      await customer.getByRole('button',{name:'Xem tổng kết chi phí',exact:true}).click();
      await customer.locator('[data-billing="room-refunded"]').filter({hasText:/1\.000\.000/}).waitFor();
      await customer.goto(primary+'/membership');
      await customer.getByText('-100 điểm',{exact:true}).waitFor();
      const {rows:[state]}=await sql.query(`SELECT
        (SELECT count(*)::int FROM booking.invoices WHERE payment_id=$1) AS documents,
        (SELECT count(*)::int FROM booking.loyalty_point_transactions t
          JOIN booking.memberships m ON m.id=t.membership_id
          WHERE m.user_id=$2 AND t.transaction_type='REVERSAL') AS reversals`,[payment.id,invoiceCustomer]);
      assert.deepEqual(state,{documents:2,reversals:1});
    } finally { await customer.close(); }
  });
}
