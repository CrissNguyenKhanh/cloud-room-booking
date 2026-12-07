# CloudStay 2.0 — Backend Foundation & Platform Audit

- **Audit Date**: 2026-12-05
- **Auditor**: Khánh (Platform & Administration Lead)
- **Repository**: `cloud-room-booking` (`https://github.com/CrissNguyenKhanh/cloud-room-booking`)
- **Frontend Reference**: `MiroCloudFE` (`https://github.com/CrissNguyenKhanh/MiroCloudFE`, inspected locally at `../MiroCloudFE`)

---

## 1. Git & Baseline Verification Snapshot

| Item | Observed State | Status |
|---|---|---|
| Current local branch | `chore/docker-local-isolated` | VERIFIED |
| Current `HEAD` commit | `c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882` (`feat(booking): integrate post-stay reviews with payment and media`) | VERIFIED |
| `origin/chore/docker-local-isolated` | `c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882` (matches local `HEAD`) | VERIFIED |
| `origin/main` | `73fdfa2128e2a5d696bfdf1c699ab2bb841fbe33` (`Merge pull request #8 from CrissNguyenKhanh/fix/booking-api-contract-alignment`) | VERIFIED |
| Local `main` | `97d507310c5371c434d22597a1b7f6c76b912417` (behind `origin/main`) | VERIFIED |
| PR #9 (`chore/docker-local-isolated` -> `main`) | **Not merged into `main` yet**; `origin/main` (`73fdfa21`) is an ancestor of `HEAD` (`c2a1e93`), with 6 commits / 32 files ahead | VERIFIED |
| Untracked / gitignored local artifacts | Untracked 0-byte `psql` file at repo root; gitignored `.env.docker.local`, `infra/postgres/01-create-service-schemas.sh.crlf.backup`, `services/*/.env`, `services/*/node_modules/` | VERIFIED |
| Frontend `origin/main` | `0b45a8c2bb298eea5cda0f98562602a65dfc14fc` (PR #10 `feat/room-card-real-media`, after PR #9 payment/media/Cloudflare integration; newer than snapshot `e2bcef09`) | VERIFIED |
| Frontend local checked-out branch | `fix/full-ui-typography-responsive` (`62e65a2695641cc0d375d0c071bc13a7589d0fe6`) | VERIFIED |
| Baseline syntax checks (`npm run check`) | Exit 0 on all 3 services (`identity-service`, `booking-service`, `notification-service`) | PASS |
| Baseline unit tests (`npm test`) | 121/121 passed using in-memory fakes (Identity: 9, Booking: 62, Notification: 50) | PASS |
| Local Docker / PostgreSQL runtime | Docker Desktop engine pipe not running; no local PostgreSQL service or `psql` binary running; ports `5432`, `5433`, `5434`, `3001`, `3002`, `3003` inactive | BLOCKED / NOT VERIFIED |
| `compose.local.yaml` validation | `docker compose -f compose.local.yaml --env-file .env.docker.local config --quiet` exited 0 | PASS |
| `compose.yaml` validation | Fails without root `.env` (expected because `.env` is intentionally absent from git) | NOT VERIFIED |

### Baseline Conclusion

- Local branch `chore/docker-local-isolated` (`c2a1e93`) already contains Payment (`003_payments.sql`), Room Media (`004_room_media.sql`), Post-Stay Reviews (`005_reviews.sql`), and isolated Docker Compose setup (`compose.local.yaml`, `compose.backup.yaml`).
- Because `MiroCloudFE` `origin/main` already consumes Payment, Room Media, and Reviews, `chore/docker-local-isolated` is the **correct, Frontend-compatible baseline** for continuing development.
- Do **not** merge or rebase automatically; keep all Platform & Administration work in the local working tree on `chore/docker-local-isolated` for Khánh to review before committing/merging PR #9.

---

## 2. Existing Endpoints Inventory (Pre-Implementation Source Truth)

### `identity-service` (port `3001`)
- `GET /health` — Public health check (`IMPLEMENTED`)
- `GET /ready` — Public DB `SELECT 1` readiness check (`IMPLEMENTED`)
- `POST /api/v1/auth/register` — Public register (`USER` default role; returns created user without token) (`PARTIALLY IMPLEMENTED`)
- `POST /api/v1/auth/login` — Public login returning `{ access_token, token_type, expires_in }` (`PARTIALLY IMPLEMENTED`)
- `GET /api/v1/users/me` — Authenticated user profile (`PARTIALLY IMPLEMENTED`)
- `GET /api/v1/admin/users` — `ADMIN`-only unpaginated list of all users (`PARTIALLY IMPLEMENTED`)
- `PATCH /api/v1/admin/users/:id/status` — `ADMIN`-only lock/unlock user (`PARTIALLY IMPLEMENTED`)
- `GET /internal/v1/users/:id/status` — Internal `X-Service-Key` lookup returning `{ id, role, status }` (`PARTIALLY IMPLEMENTED`)

### `booking-service` (port `3002`, owned by Thạch / Hiền / Nam)
- `GET /health`, `GET /ready` (`IMPLEMENTED`)
- Public rooms/search/media/reviews/unavailable-dates/alternatives (`IMPLEMENTED`)
- Customer bookings, payments, cancellations, reviews (`IMPLEMENTED`)
- Admin rooms, room media, bookings, reviews, outbox (`IMPLEMENTED`)

### `notification-service` (port `3003`)
- `GET /health`, `GET /ready` (`IMPLEMENTED`)
- `POST /internal/v1/events` — `X-Service-Key` event ingestion with `event_id` deduplication; supports `BOOKING_CREATED` and `BOOKING_CANCELLED` + WebSocket fan-out (`IMPLEMENTED`)
- `GET /api/v1/notifications` — Authenticated list (customer sees own; `ADMIN` sees `admin_visible` + own) (`PARTIALLY IMPLEMENTED`)
- `PATCH /api/v1/notifications/:id/read` — Authenticated mark single notification read (isolated per-admin read receipts for `admin_visible`) (`IMPLEMENTED`)
- `WS /ws` — WebSocket realtime signal channel with `AUTH` handshake and `USER` / `ADMIN` audiences (`PARTIALLY IMPLEMENTED`)

---

## 3. Detailed Audit Findings by Category

### `IMPLEMENTED`
1. **Three-service Microservices architecture**: Independent `package.json`, `Dockerfile`, `db/migrations`, `scripts/migrate.js`, no cross-schema FKs, no cross-service runtime imports.
2. **Error Envelope & `X-Request-Id`**: Consistent `{ error: { code, message, details? }, request_id }` and `X-Request-Id` header propagation across all three services.
3. **Password Hashing & Strict Zod Inputs**: `bcryptjs` (cost 12) for password hashing; `.strict()` Zod schemas on auth/admin inputs preventing basic mass assignment.
4. **Booking Concurrency & Outbox**: PostgreSQL `btree_gist` exclusion constraint (`bookings_no_overlap`), transactional idempotency, transactional outbox, and payment invariants in `booking-service` (with 62 passing unit tests).
5. **Notification Deduplication & Per-Admin Read Isolation**: `event_id` unique constraint and `notification.admin_notification_reads` table properly isolate admin reads from customer reads and from other admins.

### `PARTIALLY IMPLEMENTED`
1. **Role System**: Only `USER` and `ADMIN` exist in `identity.users` (`CHECK (role IN ('USER', 'ADMIN'))`), whereas CloudStay 2.0 requires 6 account roles (`CUSTOMER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER`, `ADMIN`) plus conceptual `GUEST`. Note: `MiroCloudFE` already expects `CUSTOMER` in contract tests (`contracts.test.js`) and defaults display to `customer` (`AdminUsersPage.jsx`).
2. **Authorization Middleware**: Only `requireRole(singleRole)` exists in `identity-service` and `booking-service`; `notification-service` has no role/permission middleware. Missing `requireAnyRole`, `requirePermission`, `requireOwnership`, and centralized permission matrix.
3. **Seed Scripts**: `identity-service/scripts/seed.js` only seeds one optional `ADMIN` from `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` and unconditionally overwrites `password_hash` on conflict. Missing idempotent local/test demo accounts for all 6 roles.
4. **Notification Center**: Missing pagination, read/unread and type filtering, `unread_count` endpoint, and atomic `PATCH /api/v1/notifications/read-all` (currently `MiroCloudFE` loops `PATCH /:id/read` client-side).
5. **npm `check` Scripts**: `identity-service` and `booking-service` `npm run check` only syntax-check `src/server.js` and `src/app.js`, omitting middleware, controllers, services, repositories, scripts, and tests.
6. **Documentation**: `docs/team-ownership.md`, `docs/api-contract.md`, `docs/database-design.md`, and `README.md` reflect Cloud Room Booking 1.0 (e.g., meeting room slots and old team ownership) rather than CloudStay 2.0.

### `MISSING` (Khánh Platform & Administration Scope)
1. **User Profile API**: `phone`, `avatar_url`, `preferred_language` columns; `PATCH /api/v1/users/me`; `PATCH /api/v1/users/me/password`.
2. **User Management Enhancements**: Search (`q`), filters (`role`, `status`), pagination (`page`, `limit`, `meta`), sorting, and `GET /api/v1/admin/users/:id`.
3. **Staff Management API**: `POST /api/v1/admin/staff`, `PATCH /api/v1/admin/staff/:id`, `PATCH /api/v1/admin/users/:id/role`.
4. **Super Admin Dashboard API (P1)**: `GET /api/v1/admin/dashboard` returning real PostgreSQL aggregations on user/staff/status/registration/audit metrics.
5. **Audit Logs (P1)**: `identity.audit_logs` table, automatic recording of sensitive admin/security actions, and `GET /api/v1/admin/audit-logs`.
6. **System Settings (P1)**: `identity.system_settings` table, `GET /api/v1/settings/public`, `GET /api/v1/admin/settings`, and `PATCH /api/v1/admin/settings`.
7. **Contracts & Team Handoff Docs**: `docs/contracts/*` and `docs/team/*` for Thạch, Hiền, Nam, and Khánh.

### `BUG`
1. **Missing `status === 'ACTIVE'` enforcement in `notification-service` (`services/notification-service/src/middleware/auth.js`)**: Unlike `identity-service` and `booking-service`, `verifyAccessToken` never rejects tokens with `status !== 'ACTIVE'`, allowing locked accounts to access `/api/v1/notifications*` and WebSocket `/ws`.
2. **Legacy `'USER'` role mismatch in `notification-service` (`services/notification-service/src/services/notification-service.js`)**: `isAdminVisibleEvent` and `buildNotificationPayload` check `cancelled_by === 'USER'` only; once customer accounts use `'CUSTOMER'`, any future event passing `'CUSTOMER'` would fail `adminVisible` detection unless both `'USER'` and `'CUSTOMER'` are handled.
3. **JSON parse error code (`error-handler.js` across services)**: Express `express.json()` emits `SyntaxError` (`status: 400`, no `code`), causing error handlers to return `{ code: "INTERNAL_ERROR" }` with HTTP `400` instead of `INVALID_JSON`.
4. **Notification 500 error logging (`services/notification-service/src/middleware/error-handler.js`)**: Unlike `identity-service` and `booking-service`, `notification-service` swallows `500` error logs in `errorHandler`.

### `SECURITY RISK`
1. **No Session Revocation / Staleness Check on Lock, Role Change, or Password Change (`identity-service`)**: `authMiddleware` relies purely on JWT claims (`status`, `role`) without verifying current database state or `session_version`, allowing locked users or demoted staff to continue using `identity-service` endpoints until JWT `exp` (default `1h`).
2. **No Self-Lock or Last-Admin Protection (`identity-service`)**: `PATCH /api/v1/admin/users/:id/status` permits an `ADMIN` to lock themselves or lock the last remaining active `ADMIN` account, potentially stranding platform administration.
3. **No Brute-Force / Abuse Rate Limiting (`identity-service`)**: `POST /api/v1/auth/login` and `POST /api/v1/auth/register` have no request throttling.
4. **Seed Password Overwrite Risk (`services/identity-service/scripts/seed.js`)**: `ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash` overwrites the admin password on every container boot if `SEED_ADMIN_*` is set, and lacks a production guard for demo seed data.
5. **WebSocket `maxPayload` Unbounded & Missing-Origin Risk (`services/notification-service/src/realtime/notification-websocket.js`)**: `WebSocketServer` does not specify `maxPayload`, and `handleUpgrade` allows upgrades when the `Origin` header is omitted (`requestOrigin` undefined).
6. **Cross-Service Revocation Gap (Design Limitation)**: `booking-service` only calls `/internal/v1/users/:id/status` on `POST /api/v1/bookings`; `notification-service` and other `booking-service` routes validate JWTs statelessly (`exp` = `1h`). This must be mitigated where possible and explicitly documented as a bounded stateless TTL window rather than claiming full cross-service instant revocation.

### `BLOCKED` / `NOT VERIFIED`
1. **Live PostgreSQL Migrations & Seed Execution (`BLOCKED` / `NOT VERIFIED`)**: Local Docker daemon is stopped and no local PostgreSQL instance is running. Must not touch Neon production.
2. **Live Docker Compose Smoke Test (`BLOCKED` / `NOT VERIFIED`)**: Docker Desktop engine unavailable in current environment.
3. **Multi-Origin / Real Browser E2E Verification (`NOT VERIFIED`)**: Verified statically against `MiroCloudFE` source and `contracts.test.js`; live browser/HTTP integration across FE + BE requires starting local Postgres/Docker.

---

## 4. Team Conflict & Frontend Compatibility Assessment

1. **Module Isolation**:
   - Thạch (Rooms, Availability, Bookings, Wishlist, Reviews, Media), Hiền (Payments, Refunds, Invoices, Vouchers, Promotions, Membership, Loyalty, Hotel Services, Revenue), and Nam (Receptionist, Check-in/out, Stay, Housekeeping, Maintenance, Operations Dashboard) all develop inside `booking-service` (or future modules).
   - Keeping `booking-service` business routes/services/migrations untouched (modifying only `booking-service/src/middleware/auth.js`, `service-clients.js` compatibility, and RBAC regression tests) eliminates merge conflicts.
2. **Frontend (`MiroCloudFE`) Compatibility Guardrails**:
   - Preserve `{ data }` and `{ data, meta }` JSON response envelopes and `{ error: { code, message }, request_id }` error envelope.
   - Preserve `POST /api/v1/auth/register` returning `201 { data: user }` (without token) and `POST /api/v1/auth/login` returning `{ data: { access_token, token_type: 'Bearer', expires_in } }`.
   - Preserve WebSocket `NOTIFICATION_CREATED` `audience: 'USER'` and `audience: 'ADMIN'` values (because `Header.jsx` filters `audience === 'USER'` and `AdminLayout.jsx` filters `audience === 'ADMIN'`).
   - Preserve `booking-service` `BOOKING_CANCELLED` `cancelled_by: 'ADMIN' | 'USER'` contract while updating `notification-service` to accept both `'USER'` and `'CUSTOMER'`.
   - Preserve `/api/v1/admin/*` compatibility for `ADMIN`, and keep `role: 'CUSTOMER'` serialized in uppercase snake_case JSON so `MiroCloudFE`'s `normalizeUser` (`role.toLowerCase()`) produces `'customer'`.
