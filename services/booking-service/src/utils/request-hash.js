import { createHash } from 'node:crypto';
import { voucherCode } from '../modules/commerce/promotion-pricing.js';

export function bookingRequestHash(payload) {
  const canonical = {
    room_id:payload.room_id,
    check_in_date:payload.check_in_date,
    check_out_date:payload.check_out_date,
    guests:payload.guests,
  };
  if (payload.price_confirmation !== undefined || payload.voucher_code !== undefined || payload.promotion_id !== undefined) {
    canonical.price_confirmation = payload.price_confirmation ?? null;
    canonical.voucher_code = payload.voucher_code === undefined ? null : voucherCode(payload.voucher_code);
    canonical.promotion_id = payload.promotion_id?.toLowerCase() ?? null;
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
