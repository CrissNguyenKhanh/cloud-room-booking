import { z } from 'zod';
import { ApiError } from '../../utils/errors.js';
import { readRevenue } from './revenue-repository.js';

const dayMs = 86_400_000;
const dateLabel = (milliseconds) => new Date(milliseconds).toISOString().slice(0, 10);
const businessDate = z.iso.date().refine((value) => value >= '1900-01-01' && value <= '9998-12-31');
const query = z.object({
  from: businessDate,
  to: businessDate,
  timezone: z.literal('Asia/Ho_Chi_Minh'),
  granularity: z.enum(['day', 'month']),
}).strict().superRefine(({ from, to }, ctx) => {
  const duration = Date.parse(to) - Date.parse(from);
  if (duration <= 0 || duration > 366 * dayMs) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'Khoảng báo cáo phải từ 1 đến 366 ngày.' });
  }
});

const cashFields = ['gross_amount', 'refunded_amount', 'payment_count', 'refund_count'];
const bookingFields = ['booking_count', 'original_amount', 'discount_amount', 'final_amount'];
const serviceFields = ['completed_count', 'uncollected_amount'];

function amounts(rows, fields) {
  return Object.fromEntries(fields.map((field) => [
    field, rows.reduce((sum, row) => sum + BigInt(row[field]), 0n).toString(),
  ]));
}

function cashTotals(rows) {
  const totals = amounts(rows, cashFields);
  const gross = BigInt(totals.gross_amount);
  const count = BigInt(totals.payment_count);
  return {
    ...totals,
    net_amount: (gross - BigInt(totals.refunded_amount)).toString(),
    average_payment_amount: count === 0n ? '0' : ((gross + count / 2n) / count).toString(),
  };
}

function metrics(rows) {
  return {
    cash: cashTotals(rows),
    bookings: amounts(rows, bookingFields),
    services: amounts(rows, serviceFields),
  };
}

function compareNet(current, previous) {
  const delta = BigInt(current) - BigInt(previous);
  const base = BigInt(previous);
  const denominator = base < 0n ? -base : base;
  if (denominator === 0n) return { net_change_amount: delta.toString(), net_change_percent: null };

  const absoluteDelta = delta < 0n ? -delta : delta;
  const hundredths = (absoluteDelta * 10_000n + denominator / 2n) / denominator;
  const sign = delta < 0n && hundredths > 0n ? '-' : '';
  return {
    net_change_amount: delta.toString(),
    net_change_percent: sign + String(hundredths / 100n) + '.' + String(hundredths % 100n).padStart(2, '0'),
  };
}

// Compatibility guard for reports.read on the Commerce baseline. Replace with
// Platform's shared reports.read middleware when the branches are integrated.
export function requireRevenueRead(req, _res, next) {
  if (req.user?.role === 'MANAGER' || req.user?.role === 'ADMIN') return next();
  return next(new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền xem báo cáo.'));
}

export function createRevenueController(pool) {
  return async (req, res) => {
    const { from, to, timezone, granularity } = query.parse(req.query);
    // UTC date labels here are civil-day arithmetic, not query timestamp bounds.
    const previousFrom = dateLabel(2 * Date.parse(from) - Date.parse(to));
    const rows = await readRevenue(pool, { from, to, previousFrom, timezone, granularity });
    const current = rows.filter((row) => row.scope === 'current');
    const summary = metrics(current);
    const previousCash = cashTotals(rows.filter((row) => row.scope === 'previous'));
    res.json({ data: {
      currency: 'VND', timezone, granularity, range: { from, to }, summary,
      previous: { range: { from: previousFrom, to: from }, summary: { cash: previousCash } },
      comparison: compareNet(summary.cash.net_amount, previousCash.net_amount),
      series: current.map((row) => ({ from: row.from, to: row.to, ...metrics([row]) })),
    } });
  };
}
