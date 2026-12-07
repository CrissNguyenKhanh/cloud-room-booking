import { createHmac } from 'node:crypto';
import { ApiError } from '../../utils/errors.js';
import { membershipTier, meetsMinimumTier } from './tier-policy.js';

const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
export const voucherCode = (value) => value.trim().toUpperCase();
export const offerSelected = (input) => input.voucher_code !== undefined || input.promotion_id !== undefined;
export const priceChanged = () => new ApiError(409, 'PRICE_CHANGED', 'Giá hoặc ưu đãi đã thay đổi. Hãy cập nhật và xác nhận lại.');

const unavailable = () => new ApiError(409, 'PROMOTION_UNAVAILABLE', 'Ưu đãi không còn hiệu lực hoặc không áp dụng cho cách chọn này');
const invalidVoucher = () => new ApiError(409, 'VOUCHER_UNAVAILABLE', 'Mã voucher không hợp lệ hoặc đã tạm ngưng');

export function roomAmount(room, nights) {
  const amount = BigInt(room.price_per_night) * BigInt(nights);
  if (amount < 0n || amount > maxSafe) throw new ApiError(409, 'PRICE_OUT_OF_RANGE', 'Giá phòng vượt giới hạn thanh toán');
  return amount;
}

export function discountFor(original, rule) {
  if (original < BigInt(rule.min_amount)) {
    throw new ApiError(409, 'PROMOTION_MINIMUM', 'Giá phòng chưa đạt mức tối thiểu của ưu đãi');
  }
  const value = BigInt(rule.discount_value);
  let discount = rule.discount_type === 'PERCENT_BPS' ? original * value / 10000n : value;
  if (rule.max_discount != null && discount > BigInt(rule.max_discount)) discount = BigInt(rule.max_discount);
  if (discount <= 0n || discount >= original) {
    throw new ApiError(409, 'PROMOTION_AMOUNT_INVALID', 'Ưu đãi phải giảm một khoản dương và giữ giá cuối dương');
  }
  return discount;
}

async function membership(db, userId, required, locked) {
  const lock = required && locked ? 'FOR NO KEY UPDATE' : '';
  const { rows: [member] } = await db.query(`SELECT id,status FROM booking.memberships WHERE user_id=$1 ${lock}`, [userId]);
  if (!required) return { eligible:member?.status === 'ACTIVE', tier:null };
  if (member?.status !== 'ACTIVE') {
    throw new ApiError(409, 'PROMOTION_MEMBERSHIP_REQUIRED', 'Ưu đãi cần tài khoản thành viên đang hoạt động');
  }
  // Payment and refund append only after locking this membership. Read totals after the lock.
  const { rows: [points] } = await db.query(`
    SELECT COALESCE(sum(points_delta),0)::text AS qualifying
    FROM booking.loyalty_point_transactions
    WHERE membership_id=$1 AND transaction_type IN ('EARN','REVERSAL')`, [member.id]);
  return { eligible:true, tier:membershipTier(points.qualifying,member.status) };
}

async function offer(db, input, userId, locked) {
  let promotionId = input.promotion_id;
  const code = input.voucher_code;
  if (code) {
    const { rows: [reference] } = await db.query('SELECT promotion_id FROM booking.vouchers WHERE code=$1', [code]);
    if (!reference) throw invalidVoucher();
    promotionId = reference.promotion_id;
  }
  const lock = locked ? 'FOR NO KEY UPDATE' : '';
  const { rows: [promotion] } = await db.query(
    `SELECT p.*,p.discount_value::text,p.max_discount::text,p.min_amount::text FROM booking.promotions p WHERE id=$1 ${lock}`,
    [promotionId]);
  if (!promotion || (!code && promotion.visibility !== 'PUBLIC')) throw unavailable();

  let voucher = null;
  if (code) {
    const { rows: [row] } = await db.query(
      `SELECT id,version,active FROM booking.vouchers WHERE code=$1 AND promotion_id=$2 ${lock}`, [code,promotionId]);
    if (!row?.active) throw invalidVoucher();
    voucher = row;
  }
  const member = await membership(db,userId,promotion.requires_membership,locked);
  if (promotion.minimum_tier && !meetsMinimumTier(member.tier.current_tier,promotion.minimum_tier)) {
    throw new ApiError(409, 'PROMOTION_TIER_REQUIRED', 'Hạng thành viên chưa đạt yêu cầu ưu đãi');
  }
  const { rows: [availability] } = await db.query(`
    SELECT p.active AND clock_timestamp() >= p.starts_at AND clock_timestamp() < p.ends_at AS active,
      (SELECT count(*) FROM booking.bookings WHERE promotion_id=p.id) AS uses,
      (SELECT count(*) FROM booking.bookings WHERE promotion_id=p.id AND user_id=$2) AS own_uses
    FROM booking.promotions p WHERE id=$1`, [promotionId,userId]);
  if (!availability.active) throw unavailable();
  if ((promotion.usage_limit !== null && Number(availability.uses) >= promotion.usage_limit)
    || (promotion.per_user_limit !== null && Number(availability.own_uses) >= promotion.per_user_limit)) {
    throw new ApiError(409, 'PROMOTION_LIMIT', 'Ưu đãi đã hết lượt sử dụng');
  }
  return { promotion,voucher,member };
}

export class PromotionPricing {
  constructor(signingKey) { this.signingKey = signingKey; }

  async calculate(db, input, userId, room, nights, { locked = false } = {}) {
    const original = roomAmount(room,nights);
    const selected = offerSelected(input);
    const applied = selected ? await offer(db,input,userId,locked) : null;
    const { promotion, voucher } = applied ?? {};
    const discount = applied ? discountFor(original,promotion) : 0n;
    const final = original - discount;
    const pricing = {
      currency:'VND', original_amount:String(original), discount_amount:String(discount), final_amount:String(final),
    };
    if (applied) {
      Object.assign(pricing,{
        promotion_id:promotion.id, voucher_id:voucher?.id ?? null, promotion_name:promotion.name,
        policy:{
          promotion_version:promotion.version, voucher_version:voucher?.version ?? null,
          discount_type:promotion.discount_type, discount_value:promotion.discount_value,
          max_discount:promotion.max_discount, min_amount:promotion.min_amount,
          starts_at:promotion.starts_at, ends_at:promotion.ends_at, usage_limit:promotion.usage_limit,
          per_user_limit:promotion.per_user_limit, requires_membership:promotion.requires_membership,
          minimum_tier:promotion.minimum_tier, membership_tier:applied.member.tier?.current_tier ?? null,
          tier_policy_version:applied.member.tier?.policy_version ?? null,
        },
      });
    }
    const confirmation = createHmac('sha256',this.signingKey).update(JSON.stringify([
      'booking-price-v1',userId,input.room_id,input.check_in_date,input.check_out_date,input.guests,
      input.voucher_code ?? null,input.promotion_id ?? null,String(room.price_per_night),pricing,
    ])).digest('hex');
    if (locked) {
      if (confirmation !== input.price_confirmation) throw priceChanged();
      return { pricing:selected ? pricing : null, totalPrice:Number(final) };
    }
    const member = applied?.member ?? await membership(db,userId,false,false);
    const { rows: [policy] } = await db.query('SELECT earn_rate_vnd FROM booking.loyalty_room_mock_v1_policy()');
    return { pricing, price_confirmation:confirmation,
      estimated_points:member.eligible ? String(final / BigInt(policy.earn_rate_vnd)) : null };
  }
}
