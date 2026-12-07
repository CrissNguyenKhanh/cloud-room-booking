import assert from 'node:assert/strict';
import { join } from 'node:path';
import { evidence,runCase } from './support.mjs';

const name='Ưu đãi Silver phòng MOCK';
const code='SAVE-SILVER-CI';
const date=(days)=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
const clock=(minutes)=>new Date(Date.now()+minutes*60000).toISOString().slice(0,16);
const exact=(name)=>({name,exact:true});
async function capture(page,file) {
  await page.evaluate(()=>{
    document.activeElement?.blur();
    window.scrollTo({top:0,behavior:'instant'});
  });
  await page.screenshot({path:join(evidence,file),fullPage:true});
}

export async function verifyPromotionBrowser({browser,manager,login,primary,backend,sql,promotionCustomer,promotionRoom,payButton,present,pageWidth}) {
  await runCase(['012/TC-05'],'real staff promotion/voucher, Silver checkout, ambiguous retry, discounted payment and invoice/refund trail',async ()=>{
    const customer=await browser.newPage({viewport:{width:360,height:850}});
    customer.setDefaultTimeout(10000);
    const manage=primary+'/promotions/manage';
    const membership=primary+'/membership';
    const checkout=(offset)=>primary+`/checkout/${promotionRoom}?checkIn=${date(offset)}&checkOut=${date(offset+1)}&guests=1`;
    const means=async (label)=>{
      await customer.getByRole('button',exact(label)).click();
      await customer.getByRole('dialog').getByRole('button',exact('Xác nhận')).click();
    };
    const pay=async (booking)=>{
      const done=customer.waitForResponse((r)=>r.url()===backend+`/api/v1/bookings/${booking}/payments`
        && r.request().method()==='POST');
      await payButton(customer).click();
      const response=await done;
      assert.equal(response.status(),201);
      const {data}=await response.json();
      await present(customer,'Đã thanh toán');
      return data;
    };
    const apply=async (value)=>{
      const field=customer.getByLabel('Mã voucher',{exact:true});
      await field.fill(value);
      await customer.getByRole('button',exact('Áp dụng mã')).click();
    };
    const consent=()=>customer.getByRole('checkbox',{name:/Tôi xác nhận ngày lưu trú/}).check();
    const confirm=()=>customer.getByRole('button',{name:/Xác nhận đặt phòng/}).click();
    const currency=(field,pattern)=>customer.locator(`[data-pricing="${field}"]`).filter({hasText:pattern}).waitFor();
    try {
      await manager.setViewportSize({width:1280,height:850});
      await manager.goto(manage);
      await manager.getByRole('button',exact('Tạo chương trình')).click();
      let dialog=manager.getByRole('dialog');
      for (const [label,value] of [['Tên chương trình',name],['Mô tả','Giảm 20% tiền phòng MOCK'],['Giá trị giảm','2000'],
        ['Bắt đầu',clock(-15)],['Kết thúc',clock(30)],['Giới hạn toàn chương trình','10'],['Giới hạn mỗi khách','2']]) {
        await dialog.getByLabel(label,{exact:true}).fill(value);
      }
      await dialog.getByLabel('Yêu cầu Membership đang hoạt động',{exact:true}).check();
      await dialog.getByRole('combobox',{name:/Hạng thành viên tối thiểu/}).selectOption({label:'SILVER'});
      await dialog.getByRole('button',exact('Lưu chương trình')).click();
      await manager.getByText('Đã lưu chương trình.',{exact:true}).waitFor();
      const rule=()=>manager.getByRole('article').filter({has:manager.getByRole('heading',exact(name))});
      await rule().getByRole('button',exact('Tạo voucher')).click();
      dialog=manager.getByRole('dialog');
      await dialog.getByLabel('Mã voucher',{exact:true}).fill(code);
      await dialog.getByRole('button',exact('Lưu voucher')).click();
      await manager.getByText('Đã lưu voucher.',{exact:true}).waitFor();
      await capture(manager,'promo-staff.png');
      for (const width of [360,1280]) {
        await manager.setViewportSize({width,height:850});
        assert.equal(await pageWidth(manager),true);
      }

      await login(customer,'promotion@example.test');
      await customer.goto(membership);
      await means('Tham gia chương trình');
      await customer.getByRole('heading',exact('Hạng Standard')).waitFor();
      await customer.goto(checkout(14));
      await apply(code);
      await customer.getByText('Hạng thành viên chưa đạt yêu cầu ưu đãi',{exact:true}).waitFor();
      await capture(customer,'promo-membership.png');
      await customer.goto(checkout(10));
      await consent();
      await confirm();
      await customer.waitForURL((u)=>u.pathname.startsWith('/booking/success/'));
      const baseline=await pay(new URL(customer.url()).pathname.split('/').at(-1));
      assert.equal(baseline.amount,1000000);
      await customer.goto(membership);
      await customer.getByRole('heading',exact('Hạng Silver')).waitFor();

      await customer.goto(checkout(14));
      await currency('final',/1\.000\.000/);
      await capture(customer,'promo-checkout-before-mobile.png');
      await apply('MISSING-CI');
      await customer.getByText('Mã voucher không hợp lệ hoặc đã tạm ngưng',{exact:true}).waitFor();
      await apply(code);
      await customer.getByText('Đã áp dụng '+name+'.',{exact:true}).waitFor();
      await customer.getByRole('button',exact('Bỏ ưu đãi')).click();
      await currency('final',/1\.000\.000/);
      await apply(code);
      await customer.getByText('Đã áp dụng '+name+'.',{exact:true}).waitFor();
      await currency('original',/1\.000\.000/);
      await currency('discount',/200\.000/);
      await currency('final',/800\.000/);
      await customer.getByText(/Dự kiến 80 điểm/).waitFor();
      assert.equal(await pageWidth(customer),true);
      await capture(customer,'promo-checkout-mobile.png');
      await customer.setViewportSize({width:1280,height:850});
      assert.equal(await pageWidth(customer),true);

      const requests=[];
      await customer.route(backend+'/api/v1/bookings',async (route)=>{
        if (route.request().method()!=='POST') return route.continue();
        const key=(await route.request().allHeaders())['idempotency-key'];
        requests.push({key,body:route.request().postDataJSON()});
        const result=await route.fetch();
        if (requests.length===1 && result.status()===201) {
          return route.fulfill({response:result,status:503,json:{error:{code:'TEST_RESPONSE_LOST'}}});
        }
        return route.fulfill({response:result});
      });
      try {
        await consent();
        await confirm();
        await customer.getByText('Chưa xác định kết quả đặt phòng',{exact:true}).waitFor();
        await customer.reload();
        await customer.getByRole('button',exact('Gửi lại cùng yêu cầu')).click();
        await customer.waitForURL((u)=>u.pathname.startsWith('/booking/success/'));
        assert.equal(requests.length,2);
        assert.deepEqual(requests[0],requests[1]);
      } finally {await customer.unroute(backend+'/api/v1/bookings');}
      const booking=new URL(customer.url()).pathname.split('/').at(-1);
      const payment=await pay(booking);
      assert.equal(payment.amount,800000);
      await customer.goto(membership);
      await customer.getByText('+80 điểm',{exact:true}).waitFor();

      await manager.goto(primary+'/invoices/staff?q='+payment.id);
      await manager.getByRole('button',exact('Xem trước và phát hành')).click();
      await manager.getByRole('dialog').getByRole('button',exact('Phát hành chứng từ')).click();
      await manager.getByRole('link',exact('Mở chứng từ vừa phát hành')).click();
      await manager.getByRole('heading',exact('Chứng từ tiền phòng')).waitFor();
      const invoice=(await sql.query("SELECT id,amount::text FROM booking.invoices WHERE payment_id=$1 AND document_type='ROOM_PAYMENT'",[payment.id])).rows[0];
      assert.equal(invoice.amount,'800000');

      await manager.goto(primary+'/payments/refunds?booking_id='+booking);
      await manager.getByRole('button',exact('Hoàn tiền')).click();
      dialog=manager.getByRole('dialog');
      await dialog.getByLabel('Lý do hoàn tiền',{exact:true}).fill('Kiểm thử khấu trừ ưu đãi');
      await dialog.getByRole('button',exact('Hoàn tiền và hủy booking')).click();
      await manager.getByRole('region',exact('Lịch sử hoàn tiền')).waitFor();
      const {rows:[financial]}=await sql.query(`SELECT p.amount::text,
        (SELECT amount::text FROM booking.refunds WHERE payment_id=p.id) AS refund,
        (SELECT amount::text FROM booking.invoices WHERE reference_id=$2) AS adjustment,
        (SELECT count(*)::int FROM booking.loyalty_point_transactions WHERE source_payment_id=p.id AND transaction_type='REVERSAL') AS reversals
        FROM booking.payments p WHERE p.id=$1`,[payment.id,invoice.id]);
      assert.deepEqual(financial,{amount:'800000',refund:'800000',adjustment:'800000',reversals:1});

      await customer.setViewportSize({width:360,height:850});
      await customer.goto(primary+'/booking/success/'+booking);
      await customer.getByRole('region',exact('Giá phòng sau ưu đãi')).getByText(name,{exact:true}).waitFor();
      await customer.getByRole('button',exact('Xem tổng kết chi phí')).click();
      for(const [field,pattern] of [['room-original',/1\.000\.000/],['room-discount',/200\.000/],['room-booked',/800\.000/],['room-refunded',/800\.000/],['room-paid',/^0/]]) {
        await customer.locator(`[data-billing="${field}"]`).filter({hasText:pattern}).waitFor();
      }
      await capture(customer,'promo-billing.png');
      await customer.goto(primary+'/invoices/'+invoice.id);
      await customer.getByRole('heading',exact('Chứng từ tiền phòng')).waitFor();
      await customer.getByRole('region',exact('Đối chiếu hiện tại')).getByText('Thực thu',{exact:true}).waitFor();
      await capture(customer,'promo-invoice.png');

      await customer.goto(membership);
      await customer.getByText('-80 điểm',{exact:true}).waitFor();
      await means('Tạm dừng tham gia');
      await customer.getByText('Quyền lợi đang tạm ngưng.',{exact:true}).waitFor();
      await customer.goto(checkout(18));
      await apply(code);
      await customer.getByText('Ưu đãi cần tài khoản thành viên đang hoạt động',{exact:true}).waitFor();

      await manager.goto(manage);
      await manager.getByRole('button',exact('Voucher')).click();
      const voucher=()=>manager.getByRole('article').filter({has:manager.getByRole('heading',exact(code))});
      await voucher().getByText('Đã dùng 1 lượt',{exact:true}).waitFor();
      await voucher().getByRole('button',exact('Sửa voucher')).click();
      dialog=manager.getByRole('dialog');
      await dialog.getByLabel('Đang bật',{exact:true}).uncheck();
      await dialog.getByRole('button',exact('Lưu voucher')).click();
      await dialog.getByRole('button',exact('Xác nhận tạm ngưng')).click();
      await voucher().getByText('Tạm ngưng',{exact:true}).waitFor();
      await apply(code);
      await customer.getByText('Mã voucher không hợp lệ hoặc đã tạm ngưng',{exact:true}).waitFor();
      const {rows:[read]}=await sql.query(`SELECT b.total_price::text,b.pricing_snapshot->>'final_amount' AS final,
        (SELECT count(*)::int FROM booking.bookings WHERE voucher_id=b.voucher_id) AS uses
        FROM booking.bookings b WHERE id=$1 AND user_id=$2`,[booking,promotionCustomer]);
      assert.deepEqual(read,{total_price:'800000',final:'800000',uses:1});
    } finally {await customer.close();}
  });
}
