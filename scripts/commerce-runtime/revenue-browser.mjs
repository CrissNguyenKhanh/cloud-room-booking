import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runCase, evidence } from './support.mjs';
import { revenuePath, revenueRange, emptyRevenueRange, preciseRevenueRange } from './revenue-fixture.mjs';

export async function verifyRevenueBrowser({ browser, login, primary, sql, pageWidth }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, acceptDownloads: true, locale: 'vi-VN' });
  page.setDefaultTimeout(10000);
  const money = (amount) => new Intl.NumberFormat('vi-VN', { style:'currency', currency:'VND' }).format(BigInt(amount));
  const response = () => page.waitForResponse((res) => new URL(res.url()).pathname === revenuePath
    && res.request().method() === 'GET');
  const reportAfter = async (trigger) => {
    const [result] = await Promise.all([response(), trigger()]);
    return result;
  };
  const table = page.getByRole('table');
  const checkBucket = async (day, amount) => {
    const row = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name:day, exact:true }) });
    assert.equal(await row.getByRole('cell').nth(2).textContent(), money(amount));
  };
  const metric = (label) => page.locator('.revenue-metric').filter({ has: page.getByRole('heading', { name: label, exact: true }) });
  const filter = async ({ from, to, granularity = 'day' }) => {
    const inclusiveEnd = new Date(Date.parse(to) - 86400000).toISOString().slice(0,10);
    await page.getByLabel('Từ ngày').fill(from);
    await page.getByLabel('Đến ngày').fill(inclusiveEnd);
    await page.getByLabel('Nhóm theo').selectOption(granularity);
    const result = await reportAfter(() => page.getByRole('button', { name:'Áp dụng' }).click());
    assert.equal(result.status(), 200);
    const query = new URL(result.url()).searchParams;
    assert.equal(query.get('from'), from);
    assert.equal(query.get('to'), to);
    assert.equal(query.get('timezone'), revenueRange.timezone);
    assert.equal(query.get('granularity'), granularity);
    await table.waitFor();
    return (await result.json()).data;
  };
  try {
    await runCase(['013/TC-05'], 'Chromium ADMIN opens Commerce report, changes period and corroborates cash, invoices and service fees', async () => {
      await login(page, 'staff@example.test');
      await page.goto(primary + '/');
      await page.locator('.account-menu__trigger').click();
      const link = page.getByRole('link', { name:'Thực thu MOCK', exact:true });
      await link.waitFor();
      assert.equal((await reportAfter(() => link.click())).status(), 200);
      await page.getByRole('heading', { name:'Thống kê thực thu MOCK', exact:true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/reports/revenue');
      await table.waitFor();
      const first = await filter(revenueRange);
      assert.equal(first.summary.cash.gross_amount, '1100000');
      assert.equal(await metric('Tổng tiền thu').locator('strong').textContent(), money('1100000'));
      assert.equal(await metric('Tổng tiền hoàn').locator('strong').textContent(), money('1500000'));
      assert.equal(await metric('Thực thu MOCK').locator('strong').textContent(), money('-400000'));
      assert.equal(await metric('Tổng tiền thu').locator('p').textContent(), '2 payment thành công · TB ' + money('550000') + '/payment');
      assert.equal(await metric('Tổng tiền hoàn').locator('p').textContent(), '2 refund thành công');
      assert.deepEqual(await page.locator('.revenue-pricing dd').allTextContents(), ['1800000','200000','1600000'].map(money));
      assert.equal(await page.locator('.revenue-service-amount').textContent(), money('120000'));
      await checkBucket('01/01', '800000');
      await checkBucket('03/01', '-1200000');
      await page.getByText(/-133,33%/).waitFor();
      assert.equal(await page.locator('.revenue-chart__bars').first().getAttribute('title'),
        '01/01/2002 · Thu ' + money('800000') + ' · Hoàn ' + money('0') + ' · Thực thu ' + money('800000'));
      assert.equal(await page.locator('.revenue-chart__bars').count(), 3);
      await page.screenshot({ path:join(evidence,'revenue-desktop.png'), fullPage:true });
      const monthly = await filter({ ...revenueRange, granularity:'month' });
      assert.deepEqual(monthly.summary, first.summary);
      assert.equal(await page.locator('.revenue-chart__bars').count(), 1);
      await checkBucket('01/2002', '-400000');
      await page.locator('.revenue-table').screenshot({ path:join(evidence,'revenue-reconciliation.png') });
      await page.locator('.revenue-filters').screenshot({ path:join(evidence,'revenue-filters.png') });
    });

    await runCase(['013/TC-06'], 'Chromium zero-filled range, actual PostgreSQL error, same-filter retry', async () => {
      const empty = await filter(emptyRevenueRange);
      assert.equal(empty.series.length, 2);
      await page.getByRole('heading', { name:'Không có giao dịch hoặc booking trong kỳ' }).waitFor();
      await page.getByText(/không tính % thay đổi/).waitFor();
      await sql.query('ALTER TABLE booking.refunds RENAME TO refunds_unavailable_revenue_ci');
      try {
        const today = page.getByRole('button', { name:'Hôm nay', exact:true });
        assert.equal((await reportAfter(() => today.click())).status(), 500);
        await page.getByRole('alert').getByText('Không thể tải báo cáo').waitFor();
        assert.equal(await page.getByRole('button', { name:'Xuất CSV' }).isDisabled(), true);
      } finally {
        await sql.query('ALTER TABLE booking.refunds_unavailable_revenue_ci RENAME TO refunds');
      }
      const retry = page.getByRole('button', { name:'Thử lại', exact:true });
      assert.equal((await reportAfter(() => retry.click())).status(), 200);
      await table.waitFor();
    });

    await runCase(['013/TC-07'], 'Chromium exact UTF-8 CSV, negative and large amounts, 360/1280 layouts', async () => {
      await filter(preciseRevenueRange);
      await checkBucket('01/02', '9007199254740995');
      assert.ok(await pageWidth(page));
      const getCsv = async () => {
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name:'Xuất CSV', exact:true }).click();
        const file = await download;
        return { name:file.suggestedFilename(), text:await readFile(await file.path(), 'utf8') };
      };
      const large = await getCsv();
      assert.match(large.text, /^\uFEFF"Từ ngày","Đến trước ngày"/u);
      assert.match(large.text, /"2002-02-01","2002-02-02",9007199254740995,0,9007199254740995,2,0,4503599627370498/u);
      await page.setViewportSize({ width:360, height:800 });
      assert.ok(await pageWidth(page));
      await filter(revenueRange);
      assert.ok(await pageWidth(page));
      const filtered = await getCsv();
      assert.equal(filtered.name, 'cloudstay-thuc-thu-mock-2002-01-01-to-2002-01-04.csv');
      assert.match(filtered.text, /"2002-01-03","2002-01-04",0,1200000,-1200000,0,1,0/u);
      assert.doesNotMatch(filtered.text, /email|idempotency|provider_transaction|9007199254740995/u);
      const scrollArea = page.getByRole('region', { name:'Bảng đối chiếu theo kỳ' });
      assert.ok(await scrollArea.evaluate((element) => element.scrollWidth > element.clientWidth));
      await page.getByText('Cuộn bảng để xem thực thu và số giao dịch.').waitFor();
      await page.screenshot({path:join(evidence,'revenue-mobile.png'),fullPage:true});
      await scrollArea.evaluate((element) => {
        const net = element.querySelector('thead th:nth-child(4)');
        element.scrollLeft += net.getBoundingClientRect().right - element.getBoundingClientRect().right + 2;
      });
      assert.ok(await scrollArea.evaluate((element) => element.scrollLeft > 0));
      await checkBucket('03/01', '-1200000');
    });
  } finally {
    await page.close();
  }
}
