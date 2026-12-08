# CloudStay 2.0 — Notification Event Contract

## 1. Internal Event Ingestion Contract

- **Endpoint**: `POST /internal/v1/events` (`notification-service`)
- **Auth**: `X-Service-Key: <INTERNAL_SERVICE_KEY>`
- **Idempotency / Deduplication**: `event_id` (UUID) is unique in `notification.notifications`. Duplicate submissions return `200 { data: existing_notification }` without emitting duplicate WebSocket signals.

### Request Envelope
```json
{
  "event_id": "uuid",
  "event_type": "BOOKING_CREATED | BOOKING_CANCELLED",
  "aggregate_id": "uuid",
  "user_id": "uuid",
  "payload": {},
  "occurred_at": "optional ISO-8601 string"
}
```

---

## 2. Currently Implemented Event Types (Runtime Enforced)

1. **`BOOKING_CREATED`**
   - Emitted by: `booking-service` transactional outbox on booking creation.
   - Customer visibility: Always visible to `user_id`.
   - Admin visibility: `admin_visible = true` (stored once; read state tracked per admin in `notification.admin_notification_reads`).
   - WebSocket signal: Emits `{ type: "NOTIFICATION_CREATED", notification_id, event_type: "BOOKING_CREATED", audience: "USER" }` to `user_id` sockets and `audience: "ADMIN"` to `ADMIN` sockets.
2. **`BOOKING_CANCELLED`**
   - Emitted by: `booking-service` transactional outbox on cancellation.
   - `payload.cancelled_by`: `'USER'` or `'CUSTOMER'` sets `admin_visible = true`; `'ADMIN'` keeps `admin_visible = false` (customer-only notification).
   - WebSocket signal: Emits `audience: "USER"` to `user_id`, and `audience: "ADMIN"` only when `admin_visible = true`.

---

## 3. WebSocket Realtime Protocol (`/ws`)

1. Client connects to `ws://<host>:3003/ws` (Origin checked against `FRONTEND_ORIGIN` / `CORS_ALLOWED_ORIGINS`).
2. Within `5000ms`, client sends `{ "type": "AUTH", "token": "<access_token>" }` (max payload `16KB`).
3. Server verifies JWT + `status === 'ACTIVE'`, replies `{ "type": "AUTH_OK" }`, or closes with code `1008` (`Policy Violation`).
4. **Channel Audience Note**: WebSocket `audience` values (`'USER'` and `'ADMIN'`) represent notification delivery channels—not DB account role names—to maintain compatibility with `MiroCloudFE/src/realtime/notificationSocket.js`.

---

## 4. Planned Event Contracts (NOT Yet Implemented in Runtime)

> **Status**: Contract-only specifications for future sprints. `POST /internal/v1/events` currently rejects unsupported `event_type` values with `400 VALIDATION_ERROR`. Do not emit these until `notification-service` and `booking.outbox_events` constraint checks are extended in a future PR.

| Event Type | Expected Producer | Target Recipient(s) | Required `payload` Fields |
|---|---|---|---|
| `PAYMENT_COMPLETED` | Hiền (`booking-service` payments) | `user_id` + `admin_visible: true` | `booking_id`, `booking_code`, `payment_id`, `amount`, `currency` |
| `PAYMENT_FAILED` | Hiền (`booking-service` payments) | `user_id` | `booking_id`, `booking_code`, `payment_id`, `failure_reason` |
| `BOOKING_UPDATED` | Thạch / Nam | `user_id` + optional admin/staff | `booking_id`, `booking_code`, `changes` |
| `CHECK_IN_COMPLETED` | Nam (`operations`) | `user_id` | `booking_id`, `booking_code`, `room_number`, `checked_in_at` |
| `CHECK_OUT_COMPLETED` | Nam (`operations`) | `user_id` + housekeeping trigger | `booking_id`, `booking_code`, `room_number`, `checked_out_at` |
| `HOUSEKEEPING_TASK_ASSIGNED` | Nam (`operations`) | `user_id` (assigned `HOUSEKEEPING` staff ID) | `task_id`, `room_id`, `room_number`, `priority` |
| `ROOM_READY` | Nam (`housekeeping`) | Front desk / `RECEPTIONIST` channel (requires role-audience extension) | `room_id`, `room_number`, `cleaned_by` |
| `MEMBERSHIP_UPGRADED` | Hiền (`membership`) | `user_id` | `previous_tier`, `new_tier`, `points_balance` |
| `SERVICE_ORDER_UPDATED` | Hiền / Nam | `user_id` | `order_id`, `booking_id`, `service_name`, `status` |
