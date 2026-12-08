# CloudStay 2.0 — API Conventions & Platform Endpoints

## 1. Envelopes & Conventions

- **JSON Field Casing**: `snake_case` across request bodies, query params, and JSON responses (Frontend `MiroCloudFE` `mapping.js` translates between camelCase and snake_case automatically).
- **Single-Resource Success**: `{ "data": <object | null> }`
- **Paginated Collection Success**: `{ "data": [<items>], "meta": { "page": number, "limit": number, "total": number, ...extra } }`
- **Error Envelope**:
  ```json
  {
    "error": {
      "code": "STRING_ERROR_CODE",
      "message": "Human-readable Vietnamese error message",
      "details": [{ "path": "field", "message": "..." }]
    },
    "request_id": "uuid-or-supplied-X-Request-Id"
  }
  ```
- **Request Tracing**: Send `X-Request-Id` header (`^[A-Za-z0-9._-]{1,128}$`); services propagate it downstream and return it in response headers and error payloads.
- **Strict Payloads**: All endpoints validate with Zod `.strict()` and reject unknown properties (`400 VALIDATION_ERROR`). Malformed JSON returns `400 INVALID_JSON`; payloads > `32kb` return `413 PAYLOAD_TOO_LARGE`.

---

## 2. Platform & Administration API Inventory (`identity-service`, port `3001`)

### Public Settings
- `GET /api/v1/settings/public` (`Public`)
  - **200**: `{ "data": { "system_name", "hotel_name", "contact_hotline", "contact_email", "hotel_address", "default_language", "timezone", "default_check_in_time", "default_check_out_time", "support_hours", "public_policies" } }`

### User & Staff Management (ADMIN Only)
- `GET /api/v1/admin/users` (`JWT ADMIN`, `users.read`)
  - **Query**: `q` (search `full_name`/`email`), `role` (`CUSTOMER|USER|RECEPTIONIST|HOUSEKEEPING|SUPPORT|MANAGER|ADMIN`), `status` (`ACTIVE|LOCKED`), `sort` (`created_at_desc|created_at_asc|full_name_asc|email_asc`), `page` (default 1), `limit` (default 20, max 100)
  - **200**: `{ "data": [<user>], "meta": { "page", "limit", "total" } }`
- `GET /api/v1/admin/users/:id` (`JWT ADMIN`, `users.read`)
  - **200**: `{ "data": <user> }`, **404**: `USER_NOT_FOUND`
- `PATCH /api/v1/admin/users/:id/status` (`JWT ADMIN`, `users.manage`)
  - **Body**: `{ "status": "ACTIVE" | "LOCKED" }`
  - **200**: `{ "data": <user> }`, **404**: `USER_NOT_FOUND`, **409**: `SELF_LOCK_FORBIDDEN | LAST_ADMIN_PROTECTED`
- `PATCH /api/v1/admin/users/:id/role` (`JWT ADMIN`, `roles.manage`)
  - **Body**: `{ "role": "CUSTOMER" | "RECEPTIONIST" | "HOUSEKEEPING" | "SUPPORT" | "MANAGER" | "ADMIN" }`
  - **200**: `{ "data": <user> }`, **404**: `USER_NOT_FOUND`, **409**: `SELF_ROLE_CHANGE_FORBIDDEN | LAST_ADMIN_PROTECTED`
- `POST /api/v1/admin/staff` (`JWT ADMIN`, `staff.create`)
  - **Body**: `{ "email", "password" (8..72), "full_name" (2..100), "role": "RECEPTIONIST"|"HOUSEKEEPING"|"SUPPORT"|"MANAGER", "phone"?, "preferred_language"?: "vi"|"en" }`
  - **201**: `{ "data": <user> }`, **409**: `EMAIL_ALREADY_EXISTS`
- `PATCH /api/v1/admin/staff/:id` (`JWT ADMIN`, `staff.manage`)
  - **Body** (>= 1 field): `{ "full_name"?, "phone"?: string|null, "preferred_language"?, "role"?: staff role, "status"?: "ACTIVE"|"LOCKED" }`
  - **200**: `{ "data": <user> }`, **404**: `USER_NOT_FOUND`, **409**: `ADMIN_PROTECTED | NOT_STAFF_ACCOUNT | SELF_LOCK_FORBIDDEN`

### Super Admin Dashboard, Audit Logs & Settings (ADMIN Only)
- `GET /api/v1/admin/dashboard` (`JWT ADMIN`, `dashboard.read`)
  - **Query**: `days` (`1..90`, default `30`)
  - **200**: `{ "data": { "summary": { total_users, total_customers, total_staff, total_admins, active_users, locked_users }, "role_breakdown": {...}, "registrations_by_day": [{ date, count }], "recent_users": [...], "recent_audit_logs": [...], "notifications": { unread_count: number|null, available: boolean } } }`
- `GET /api/v1/admin/audit-logs` (`JWT ADMIN`, `audit.read`)
  - **Query**: `action`, `actor_id` (UUID), `target_type`, `target_id`, `from` (ISO-8601 w/ offset), `to` (ISO-8601 w/ offset), `page`, `limit`
  - **200**: `{ "data": [<audit log>], "meta": { "page", "limit", "total" } }`
- `GET /api/v1/admin/settings` (`JWT ADMIN`, `settings.manage`)
  - **200**: `{ "data": [{ key, value, is_public, description, updated_by, updated_at }] }`
- `PATCH /api/v1/admin/settings` (`JWT ADMIN`, `settings.manage`)
  - **Body** (>= 1 allow-listed key): `system_name`, `hotel_name`, `contact_hotline`, `contact_email`, `hotel_address`, `default_language`, `timezone` (IANA), `default_check_in_time` (`HH:MM`), `default_check_out_time` (`HH:MM`), `support_hours`, `public_policies`
  - **200**: `{ "data": [<updated settings>] }`

---

## 3. Notification Center Endpoints (`notification-service`, port `3003`)

- `GET /api/v1/notifications` (`JWT`, `notifications.read`)
  - **Query**: `status` (`all|read|unread`, default `all`), `type` (optional uppercase event type), `page` (default `1`), `limit` (default `50`, max `100`)
  - **200**: `{ "data": [<notification>], "meta": { "page", "limit", "total", "unread_count" } }`
- `GET /api/v1/notifications/unread-count` (`JWT`, `notifications.read`)
  - **200**: `{ "data": { "unread_count": number } }`
- `PATCH /api/v1/notifications/read-all` (`JWT`, `notifications.manage`)
  - **200**: `{ "data": { "updated_count": number, "unread_count": 0 } }`
- `PATCH /api/v1/notifications/:id/read` (`JWT`, `notifications.manage`)
  - **200**: `{ "data": <notification> }`, **404**: `NOTIFICATION_NOT_FOUND`

---

## 4. Database Migration Conventions

1. Every service owns its PostgreSQL schema (`identity`, `booking`, `notification`) and `schema_migrations` tracking table.
2. Never edit an already-applied migration file; add a new sequentially numbered `.sql` file (`002_...sql`, `003_...sql`).
3. Never add cross-schema foreign keys; cross-service references store UUID values without SQL `REFERENCES` across schemas.
4. Booking Service extensions by Thạch, Hiền, and Nam must continue numbering from `006_*.sql` onward in `services/booking-service/db/migrations/`.
