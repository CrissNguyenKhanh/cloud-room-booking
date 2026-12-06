import { membershipTier } from './tier-policy.js';

export class LoyaltyRepository {
  constructor(pool) { this.pool = pool; }

  async summary({ userId = null, membershipId = null }, { page, limit, include_tier }) {
    // The totals and selected page share one statement snapshot. Read numerics as
    // decimal strings instead of applying the global pg BIGINT number parser.
    const { rows: [result] } = await this.pool.query(`
      SELECT totals.balance, totals.total_earned, m.status AS membership_status,
        totals.qualifying_points,
        row_to_json(policy) AS policy, history.transactions,
        json_build_object('page', $3::int, 'limit', $4::int, 'total', totals.total) AS meta
      FROM booking.memberships m
      CROSS JOIN booking.loyalty_room_mock_v1_policy() policy
      CROSS JOIN LATERAL (
        SELECT COALESCE(sum(t.points_delta), 0)::text AS balance,
          COALESCE(sum(t.points_delta) FILTER (WHERE t.transaction_type = 'EARN'), 0)::text AS total_earned,
          COALESCE(sum(t.points_delta) FILTER (WHERE t.transaction_type IN ('EARN', 'REVERSAL')), 0)::text AS qualifying_points,
          count(*)::text AS total
        FROM booking.loyalty_point_transactions t WHERE t.membership_id = m.id
      ) totals
      CROSS JOIN LATERAL (
        SELECT COALESCE(jsonb_agg(entry ORDER BY entry.created_at DESC, entry.id DESC), '[]'::jsonb) AS transactions
        FROM (
          SELECT t.id, t.transaction_type, t.points_delta::text, t.created_at
          FROM booking.loyalty_point_transactions t WHERE t.membership_id = m.id
          ORDER BY t.created_at DESC, t.id DESC LIMIT $4 OFFSET $5
        ) entry
      ) history
      WHERE m.user_id = $1::uuid OR m.id = $2::uuid
    `, [userId, membershipId, page, limit, (page - 1) * limit]);
    if (!result) return null;
    const { membership_status, qualifying_points, ...summary } = result;
    return include_tier === 'true' ? { ...summary, tier: membershipTier(qualifying_points, membership_status) } : summary;
  }
}
