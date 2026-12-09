import { z } from 'zod';
import { hasPermission, normalizeRole, PERMISSIONS } from '../../config/rbac.js';
import { ApiError } from '../../utils/errors.js';
import { normalizedCode, pricingQuoteSchema } from './stay-pricing-input.js';
const uuid = z.uuid().transform((value) => value.toLowerCase());
const page = { page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(20) };
const publicQuery = z.object(page).strict();
const search = z.string().trim().min(1).max(120).optional();
const staffQuery = z.object({ ...page, q:search,
  status:z.enum(['ALL','ACTIVE','SCHEDULED','EXPIRED','PAUSED']).default('ALL') }).strict();
const voucherQuery = z.object({ ...page, q:search, promotion_id:uuid.optional(),
  status:z.enum(['ALL','ACTIVE','PAUSED']).default('ALL') }).strict();
const optionalLimit = z.number().int().min(1).max(1000000).nullable();
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const promotionFields = {
  name:z.string().trim().min(1).max(120),
  description:z.string().trim().max(800),
  discount_type:z.enum(['PERCENT_BPS','FIXED_VND']),
  discount_value:money.min(1),
  max_discount:money.min(1).nullable(),
  min_amount:money,
  starts_at:z.iso.datetime({offset:true}),
  ends_at:z.iso.datetime({offset:true}),
  active:z.boolean(),
  visibility:z.enum(['PUBLIC','PRIVATE']),
  requires_membership:z.boolean(),
  minimum_tier:z.enum(['STANDARD','SILVER','GOLD','PLATINUM']).nullable(),
  usage_limit:optionalLimit, per_user_limit:optionalLimit,
};
function validatePromotion(rule, ctx) {
  if (Date.parse(rule.ends_at) <= Date.parse(rule.starts_at)) {
    ctx.addIssue({code:'custom',path:['ends_at'],message:'Thời điểm kết thúc phải sau thời điểm bắt đầu'});
  }
  if (rule.discount_type === 'PERCENT_BPS' && rule.discount_value > 10000) {
    ctx.addIssue({code:'custom',path:['discount_value'],message:'Phần trăm tối đa 100%'});
  }
  if (rule.minimum_tier && !rule.requires_membership) {
    ctx.addIssue({code:'custom',path:['minimum_tier'],message:'Điều kiện hạng cần Membership đang hoạt động'});
  }
}
const version = z.number().int().min(0).max(2147483646);
const createPromotion = z.object(promotionFields).strict().superRefine(validatePromotion);
const updatePromotion = z.object({...promotionFields,expected_version:version}).strict().superRefine(validatePromotion);
const createVoucher = z.object({promotion_id:uuid,code:normalizedCode,active:z.boolean()}).strict();
const updateVoucher = z.object({code:normalizedCode,active:z.boolean(),expected_version:version}).strict();
const stale = () => new ApiError(409,'PROMOTION_VERSION_CONFLICT','Dữ liệu ưu đãi đã thay đổi. Hãy tải lại.');
const campaignMissing = () => new ApiError(404,'PROMOTION_NOT_FOUND','Không tìm thấy chương trình');
const duplicateCode = () => new ApiError(409,'VOUCHER_CODE_EXISTS','Mã voucher đã được sử dụng');
const columns = Object.keys(promotionFields);
const period = `CASE WHEN NOT p.active THEN 'PAUSED'
  WHEN statement_timestamp()<p.starts_at THEN 'SCHEDULED'
  WHEN statement_timestamp()>=p.ends_at THEN 'EXPIRED' ELSE 'ACTIVE' END`;

function requireActor(req, permission) {
  const id = uuid.safeParse(req.user?.id);
  if (!id.success) throw new ApiError(401, 'INVALID_TOKEN', 'JWT không có user ID hợp lệ');
  const role = normalizeRole(req.user?.role);
  if (!role || !hasPermission(role, permission)) {
    throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền sử dụng chức năng ưu đãi này');
  }
  return id.data;
}

function list(res, rows, page, limit, extra = {}) {
  res.json({ data:rows.slice(0,limit),meta:{page,limit,has_more:rows.length>limit},...extra });
}

export function createPromotionsController({ pool, bookingService }) {
  return {
    async publicList(req,res) {
      const {page,limit}=publicQuery.parse(req.query);
      const {rows}=await pool.query(`
        SELECT id,name,description,discount_type,discount_value,max_discount,min_amount,
          starts_at,ends_at,requires_membership,minimum_tier
        FROM booking.promotions WHERE visibility='PUBLIC' AND active
          AND statement_timestamp()>=starts_at AND statement_timestamp()<ends_at
        ORDER BY starts_at DESC,id DESC LIMIT $1 OFFSET $2`,[limit+1,(page-1)*limit]);
      list(res,rows,page,limit);
    },
    async quote(req,res) {
      const userId=requireActor(req,PERMISSIONS.BOOKINGS_CREATE);
      res.json({data:await bookingService.quote(userId,pricingQuoteSchema.parse(req.body))});
    },
    async staffList(req,res) {
      requireActor(req,PERMISSIONS.PROMOTIONS_MANAGE);
      const {page,limit,q,status}=staffQuery.parse(req.query);
      const {rows:[result]}=await pool.query(`WITH campaigns AS (
        SELECT p.*, ${period} AS status FROM booking.promotions p
      ), selected AS (
        SELECT c.*, (SELECT count(*)::int FROM booking.bookings WHERE promotion_id=c.id) AS usage_count
        FROM campaigns c
        WHERE ($1::text IS NULL OR strpos(lower(c.name),lower($1))>0)
          AND ($2='ALL' OR c.status=$2)
        ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4
      )
      SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC,s.id DESC),'[]'::jsonb) FROM selected s) AS data,
        (SELECT jsonb_build_object('total',count(*),
          'active',count(*) FILTER (WHERE status='ACTIVE'),
          'scheduled',count(*) FILTER (WHERE status='SCHEDULED'),
          'expired_or_paused',count(*) FILTER (WHERE status IN ('PAUSED','EXPIRED'))) FROM campaigns) AS counts`,
      [q??null,status,limit+1,(page-1)*limit]);
      list(res,result.data,page,limit,{counts:result.counts});
    },
    async createPromotion(req,res) {
      const actor=requireActor(req,PERMISSIONS.PROMOTIONS_MANAGE);
      const rule=createPromotion.parse(req.body);
      const values=columns.map((name)=>rule[name]);
      const placeholders=values.map((_,i)=>`$${i+1}`);
      const {rows:[row]}=await pool.query(`
        INSERT INTO booking.promotions (${columns.join(',')},updated_by)
        VALUES (${placeholders.join(',')},$${values.length+1}) RETURNING *`,[...values,actor]);
      res.status(201).json({data:row});
    },
    async updatePromotion(req,res) {
      const actor=requireActor(req,PERMISSIONS.PROMOTIONS_MANAGE);
      const id=uuid.parse(req.params.id);
      const {expected_version,...rule}=updatePromotion.parse(req.body);
      const values=columns.map((name)=>rule[name]);
      const assignments=columns.map((name,i)=>`${name}=$${i+4}`);
      const {rows:[row]}=await pool.query(`
        UPDATE booking.promotions SET updated_by=$3,updated_at=clock_timestamp(),version=version+1,
          ${assignments.join(',')}
        WHERE id=$1 AND version=$2 RETURNING *`,[id,expected_version,actor,...values]);
      if (!row) throw stale();
      res.json({data:row});
    },
    async voucherList(req,res) {
      requireActor(req,PERMISSIONS.PROMOTIONS_MANAGE);
      const {page,limit,q,promotion_id,status}=voucherQuery.parse(req.query);
      const {rows}=await pool.query(`
        SELECT v.*,p.name AS promotion_name,
          (SELECT count(*)::int FROM booking.bookings WHERE voucher_id=v.id) AS usage_count
        FROM booking.vouchers v JOIN booking.promotions p ON p.id=v.promotion_id
        WHERE ($1::uuid IS NULL OR v.promotion_id=$1)
          AND ($2::text IS NULL OR strpos(lower(v.code),lower($2))>0 OR strpos(lower(p.name),lower($2))>0)
          AND ($3='ALL' OR ($3='ACTIVE' AND v.active) OR ($3='PAUSED' AND NOT v.active))
        ORDER BY v.created_at DESC,v.id DESC LIMIT $4 OFFSET $5`,
      [promotion_id??null,q??null,status,limit+1,(page-1)*limit]);
      list(res,rows,page,limit);
    },
    async createVoucher(req,res) {
      const actor=requireActor(req,PERMISSIONS.PROMOTIONS_MANAGE);
      const {promotion_id,code,active}=createVoucher.parse(req.body);
      const {rows:[row]}=await pool.query(`
        INSERT INTO booking.vouchers(promotion_id,code,active,updated_by)
        VALUES ($1,$2,$3,$4) RETURNING *`,[promotion_id,code,active,actor]).catch((error)=>{
        if (error.code==='23505') throw duplicateCode();
        if (error.code==='23503') throw campaignMissing();
        throw error;
      });
      res.status(201).json({data:row});
    },
    async updateVoucher(req,res) {
      const actor=requireActor(req,PERMISSIONS.PROMOTIONS_MANAGE);
      const id=uuid.parse(req.params.id);
      const {code,active,expected_version}=updateVoucher.parse(req.body);
      const {rows:[row]}=await pool.query(`
        UPDATE booking.vouchers SET code=$3,active=$4,updated_by=$5,updated_at=clock_timestamp(),version=version+1
        WHERE id=$1 AND version=$2 RETURNING *`,[id,expected_version,code,active,actor]).catch((error)=>{
        if (error.code==='23505') throw duplicateCode();
        throw error;
      });
      if (!row) throw stale();
      res.json({data:row});
    },
  };
}
