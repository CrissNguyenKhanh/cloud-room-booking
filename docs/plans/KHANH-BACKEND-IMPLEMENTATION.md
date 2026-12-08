# CloudStay 2.0 — Khánh Backend Implementation Plan

- **Branch**: `chore/docker-local-isolated` (local working tree only — no commits, merges, or pushes)
- **Owner**: Khánh (Platform & Administration)
- **Scope**: `identity-service`, `notification-service`, shared RBAC foundation in `booking-service`, migrations/seeds, contracts, handoff docs, and automated tests.

---

## Priority 0 (Mandatory Foundation)

1. **Database Schema Migration (`identity-service/db/migrations/002_rbac_profile_session.sql`)**
   - Migrate existing `role = 'USER'` rows to `'CUSTOMER'`.
   - Expand `identity.users.role` constraint to `('CUSTOMER', 'RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT', 'MANAGER', 'ADMIN')` with default `'CUSTOMER'`.
   - Add profile & security columns: `phone`, `avatar_url`, `preferred_language` (default `'vi'`), `session_version` (default `1`), `password_updated_at`, `last_login_at`.
   - Add `identity.audit_logs` table (for admin & security events, indexed by `created_at`, `action`, `actor_id`, `target_id`).
   - Add `identity.system_settings` table with idempotent baseline public hotel/platform settings.

2. **Centralized RBAC & Authorization Middleware (All 3 Services)**
   - Implement canonical roles (`GUEST`, `CUSTOMER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER`, `ADMIN`) and backward-compatible `normalizeRole('USER') -> 'CUSTOMER'`.
   - Implement static role-to-permission matrix covering all domain groups (`PROFILE`, `USERS`, `STAFF`, `ROLES`, `ROOMS`, `BOOKINGS`, `PAYMENTS`, `PROMOTIONS`, `MEMBERSHIP`, `SERVICES`, `OPERATIONS`, `HOUSEKEEPING`, `MAINTENANCE`, `SUPPORT`, `NOTIFICATIONS`, `REPORTS`, `SETTINGS`, `AUDIT`, `DASHBOARD`).
   - Standardize middleware helpers (`authenticate` / `authMiddleware`, `requireRole`, `requireAnyRole`, `requirePermission`, `requireOwnership`, `internalAuth`).
   - Enforce `status === 'ACTIVE'` consistently in `notification-service` HTTP and WebSocket auth (`auth.js`).
   - Enforce DB-backed active status + `session_version` verification in `identity-service` `authMiddleware`, and extend `/internal/v1/users/:id/status` with `session_version`.

3. **Authentication & Security Hardening (`identity-service`)**
   - Enforce strict registration (`CUSTOMER` only), normalized email, bcryptjs hash, no password leak.
   - Add `sv` (`session_version`) claim to JWTs; preserve `iss`, `aud`, `exp`, `sub`, `role`, `status`.
   - Add login/auth abuse rate limiter (`429 RATE_LIMITED`) with `Retry-After` and clean error envelope.
   - Normalize JSON parse errors (`400 INVALID_JSON`) and body-too-large errors (`413 PAYLOAD_TOO_LARGE`).

4. **User Profile & Password Security (`identity-service`)**
   - Expand `GET /api/v1/users/me` with `phone`, `avatar_url`, `preferred_language`.
   - Add `PATCH /api/v1/users/me` (updates `full_name`, `phone`, `avatar_url`, `preferred_language`; blocks email/role/status mass assignment).
   - Add `PATCH /api/v1/users/me/password` (verifies current password, updates hash, increments `session_version` to revoke old tokens, logs audit event).

5. **User & Staff Management (`identity-service`)**
   - Upgrade `GET /api/v1/admin/users` with search (`q`), filters (`role`, `status`), pagination (`page`, `limit`, `meta`), and safe sort whitelist.
   - Add `GET /api/v1/admin/users/:id`.
   - Upgrade `PATCH /api/v1/admin/users/:id/status` with self-lock protection, last-active-ADMIN protection, `session_version` increment on lock, and transactional audit logging.
   - Add `PATCH /api/v1/admin/users/:id/role` with self-role protection, last-active-ADMIN protection, `session_version` increment, and transactional audit logging.
   - Add `POST /api/v1/admin/staff` (creates `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER` with explicit validated password — no shared default password) and `PATCH /api/v1/admin/staff/:id`.

6. **Idempotent Local/Test Seed (`identity-service/scripts/seed.js`)**
   - Preserve safe `ADMIN` bootstrap without silently resetting existing passwords unless explicitly requested.
   - Add gated local/test demo seeder (`SEED_DEMO_ACCOUNTS=true`, blocked in `NODE_ENV=production`) creating idempotent demo accounts across all 6 roles (1 ADMIN, 1 MANAGER, 1 RECEPTIONIST, 1 HOUSEKEEPING, 1 SUPPORT, 2 CUSTOMER).

---

## Priority 1 (Product Completion)

1. **Audit Logs (`identity-service`)**
   - `GET /api/v1/admin/audit-logs` with filters (`action`, `actor_id`, `target_type`, `target_id`, `from`, `to`) and pagination (`{ data, meta }`).
   - Strict sanitization stripping sensitive fields from audit metadata.

2. **Super Admin Dashboard API (`identity-service`)**
   - `GET /api/v1/admin/dashboard` querying live PostgreSQL user/role/status/registration/audit stats, with optional non-blocking notification unread count lookup when `NOTIFICATION_SERVICE_URL` is configured.

3. **System Settings (`identity-service`)**
   - `GET /api/v1/settings/public` (public non-sensitive hotel/platform settings only).
   - `GET /api/v1/admin/settings` and `PATCH /api/v1/admin/settings` (ADMIN only, allow-listed keys, transactional audit log).

4. **Notification Center & Realtime Hardening (`notification-service`)**
   - Migration `003_notification_indexes.sql` for unread & type filtering performance.
   - Upgrade `GET /api/v1/notifications` with `status` (`all|read|unread`), `type`, `page`, `limit`, and `{ data, meta: { page, limit, total, unread_count } }`.
   - Add `GET /api/v1/notifications/unread-count`.
   - Add `PATCH /api/v1/notifications/read-all` (handling both customer `read_at` and per-admin `admin_notification_reads` atomically).
   - Support `'USER'` and `'CUSTOMER'` in `cancelled_by` for `admin_visible` detection.
   - Harden WebSocket `maxPayload`, active status check, and safe `500` error logging.

---

## Documentation, Contracts, Handoffs & QA

1. Contracts: `AUTH-CONTRACT.md`, `ROLE-PERMISSION-MATRIX.md`, `API-CONVENTIONS.md`, `MODULE-BOUNDARIES.md`, `NOTIFICATION-EVENT-CONTRACT.md`.
2. Team handoffs: `THACH-BOOKING-HANDOFF.md`, `HIEN-COMMERCE-HANDOFF.md`, `NAM-OPERATIONS-HANDOFF.md`, `KHANH-PLATFORM-OWNERSHIP.md`.
3. Update `identity-service` and `notification-service` `check` scripts to cover all `.js` files, expand test suites thoroughly (auth, RBAC, profile, user/staff management, audit logs, dashboard, settings, notifications, WebSocket, booking RBAC regression), and produce `docs/reports/KHANH-BACKEND-REPORT.md`.
