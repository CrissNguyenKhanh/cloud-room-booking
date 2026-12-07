// All four independent aggregates and both date ranges share this SELECT's MVCC snapshot.
export const revenueQuery = `
  WITH ranges(scope, from_day, to_day) AS (
    VALUES ('current', $1::date, $2::date), ('previous', $3::date, $1::date)
  ), bounds AS (
    SELECT *, from_day::timestamp AT TIME ZONE $4::text AS starts_at,
      to_day::timestamp AT TIME ZONE $4::text AS ends_at
    FROM ranges
  ), buckets AS (
    SELECT scope, bucket::date,
      greatest(bucket::date, from_day) AS from_day,
      least((bucket + step)::date, to_day) AS to_day
    FROM ranges
    CROSS JOIN LATERAL (SELECT CASE $5::text WHEN 'day' THEN interval '1 day' ELSE interval '1 month' END AS step) span
    CROSS JOIN LATERAL generate_series(
      date_trunc($5::text, from_day::timestamp),
      date_trunc($5::text, (to_day - 1)::timestamp),
      step
    ) AS bucket_series(bucket)
  ), collections AS (
    SELECT scope, date_trunc($5::text, p.paid_at AT TIME ZONE $4::text)::date AS bucket,
      sum(p.amount) AS amount, count(*) AS count
    FROM bounds JOIN booking.payments p ON p.paid_at >= starts_at AND p.paid_at < ends_at
    WHERE p.status = 'SUCCEEDED' AND p.provider = 'MOCK' AND p.currency = 'VND'
    GROUP BY 1, 2
  ), reimbursements AS (
    SELECT scope, date_trunc($5::text, r.completed_at AT TIME ZONE $4::text)::date AS bucket,
      sum(r.amount) AS amount, count(*) AS count
    FROM bounds JOIN booking.refunds r ON r.completed_at >= starts_at AND r.completed_at < ends_at
    WHERE r.status = 'SUCCEEDED' AND r.provider = 'MOCK' AND r.currency = 'VND'
    GROUP BY 1, 2
  ), booking_values AS (
    SELECT scope, date_trunc($5::text, b.created_at AT TIME ZONE $4::text)::date AS bucket,
      count(*) AS count, sum(b.total_price) AS final_amount,
      sum(coalesce((b.pricing_snapshot->>'original_amount')::numeric, b.total_price)) AS original_amount,
      sum(coalesce((b.pricing_snapshot->>'discount_amount')::numeric, 0)) AS discount_amount
    FROM bounds JOIN booking.bookings b ON b.created_at >= starts_at AND b.created_at < ends_at
    WHERE scope = 'current'
    GROUP BY 1, 2
  ), service_fees AS (
    SELECT scope, date_trunc($5::text, s.status_changed_at AT TIME ZONE $4::text)::date AS bucket,
      count(*) AS count, sum(s.total_amount) AS amount
    FROM bounds JOIN booking.service_orders s ON s.status_changed_at >= starts_at AND s.status_changed_at < ends_at
    WHERE scope = 'current' AND s.status = 'COMPLETED'
    GROUP BY 1, 2
  )
  SELECT buckets.scope, to_char(buckets.from_day, 'YYYY-MM-DD') AS "from",
    to_char(buckets.to_day, 'YYYY-MM-DD') AS "to",
    coalesce(collections.amount, 0)::text AS gross_amount,
    coalesce(collections.count, 0)::text AS payment_count,
    coalesce(reimbursements.amount, 0)::text AS refunded_amount,
    coalesce(reimbursements.count, 0)::text AS refund_count,
    coalesce(booking_values.count, 0)::text AS booking_count,
    trunc(coalesce(booking_values.original_amount, 0))::text AS original_amount,
    trunc(coalesce(booking_values.discount_amount, 0))::text AS discount_amount,
    coalesce(booking_values.final_amount, 0)::text AS final_amount,
    coalesce(service_fees.count, 0)::text AS completed_count,
    coalesce(service_fees.amount, 0)::text AS uncollected_amount
  FROM buckets
  LEFT JOIN collections USING (scope, bucket)
  LEFT JOIN reimbursements USING (scope, bucket)
  LEFT JOIN booking_values USING (scope, bucket)
  LEFT JOIN service_fees USING (scope, bucket)
  ORDER BY buckets.scope, buckets.bucket
`;

export async function readRevenue(pool, { from, to, previousFrom, timezone, granularity }) {
  const { rows } = await pool.query(revenueQuery, [from, to, previousFrom, timezone, granularity]);
  return rows;
}
