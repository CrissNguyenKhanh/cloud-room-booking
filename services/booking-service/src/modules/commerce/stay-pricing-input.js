import { z } from 'zod';
import { MAX_NIGHTS, nightsBetween, todayInVietnam } from '../../utils/stay.js';
import { voucherCode } from './promotion-pricing.js';

export const normalizedCode = z.string().transform(voucherCode).pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/));
const uuid = z.uuid().transform((value) => value.toLowerCase());
const base = {
  room_id:z.uuid(), check_in_date:z.iso.date(), check_out_date:z.iso.date(),
  guests:z.number().int().min(1).max(20),
  promotion_id:uuid.optional(), voucher_code:normalizedCode.optional(),
};
function validate(value, ctx) {
  if (value.check_in_date < todayInVietnam()) {
    ctx.addIssue({ code:'custom',path:['check_in_date'],message:'Ngày nhận phòng không được ở quá khứ' });
  }
  const nights = nightsBetween(value.check_in_date,value.check_out_date);
  if (nights < 1) {
    ctx.addIssue({ code:'custom',path:['check_out_date'],message:'Ngày trả phòng phải sau ngày nhận phòng' });
  } else if (nights > MAX_NIGHTS) {
    ctx.addIssue({ code:'custom',path:['check_out_date'],message:`Tối đa ${MAX_NIGHTS} đêm mỗi lần đặt` });
  }
  if (value.promotion_id && value.voucher_code) {
    ctx.addIssue({ code:'custom',path:['voucher_code'],message:'Mỗi booking chỉ được chọn một ưu đãi' });
  }
}
export const pricingQuoteSchema = z.object(base).strict().superRefine(validate);
export const bookingCreateSchema = z.object({
  ...base, price_confirmation:z.string().regex(/^[0-9a-f]{64}$/).optional(),
}).strict().superRefine((value,ctx) => {
  validate(value,ctx);
  if ((value.promotion_id || value.voucher_code) && !value.price_confirmation) {
    ctx.addIssue({ code:'custom',path:['price_confirmation'],message:'Cần xác nhận báo giá cho ưu đãi' });
  }
});
