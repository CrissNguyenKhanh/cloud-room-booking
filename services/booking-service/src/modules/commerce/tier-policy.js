const catalogFeatures = [
  { code:'digital_card', label:'Thẻ thành viên và theo dõi điểm', status:'AVAILABLE', dependency:null },
];
const promotions = { code:'tier_offers', label:'Ưu đãi theo hạng', status:'DEPENDENCY', dependency:'Promotions' };
const vouchers = { code:'tier_vouchers', label:'Voucher theo hạng', status:'DEPENDENCY', dependency:'Vouchers' };
const stayGuide = { code:'stay_guide', label:'Hướng dẫn chuẩn bị kỳ nghỉ theo hạng', status:'PLANNED', dependency:null };
const lateCheckout = { code:'late_checkout_request', label:'Hỗ trợ yêu cầu trả phòng muộn', status:'DEPENDENCY', dependency:'Hotel Operations' };
const catalog = [
  { code:'STANDARD', label:'Standard', threshold:'0', benefits:catalogFeatures },
  { code:'SILVER', label:'Silver', threshold:'100', benefits:[...catalogFeatures,promotions] },
  { code:'GOLD', label:'Gold', threshold:'300', benefits:[...catalogFeatures,promotions,vouchers,stayGuide] },
  { code:'PLATINUM', label:'Platinum', threshold:'600', benefits:[...catalogFeatures,promotions,vouchers,stayGuide,lateCheckout] },
];

export function membershipTier(qualifyingPoints, membershipStatus) {
  const points = BigInt(qualifyingPoints);
  const index = catalog.findLastIndex((tier) => points >= BigInt(tier.threshold));
  const current = catalog[index];
  const next = catalog[index + 1];
  const start = BigInt(current.threshold);
  const target = next ? BigInt(next.threshold) : null;
  return {
    policy_version:'TIER_INTERNAL_V1',
    membership_eligible:membershipStatus === 'ACTIVE',
    qualifying_points:qualifyingPoints,
    current_tier:current.code,
    current_threshold:current.threshold,
    next_tier:next?.code ?? null,
    next_threshold:next?.threshold ?? null,
    remaining_points:target === null ? '0' : String(target - points),
    progress_bps:target === null ? 10000 : Number((points - start) * 10000n / (target - start)),
    benefits:current.benefits,
    catalog,
  };
}

export function meetsMinimumTier(current, minimum) {
  return catalog.findIndex(({ code }) => code === current) >= catalog.findIndex(({ code }) => code === minimum);
}
