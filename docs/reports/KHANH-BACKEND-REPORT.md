# CloudStay 2.0 — Backend Foundation & Platform Final Report

- **Author / Role**: Senior Backend Engineer / Software Architect / Security & QA (for Khánh — Platform & Administration)
- **Date**: 2026-12-05
- **Final Status**: **READY** (Local unit tests + Docker Compose + live PostgreSQL 17 migrations/readiness verified)

---

## 1. Repository Status & Baseline Verification

- **Current local branch**: `chore/docker-local-isolated`
- **HEAD commit**: `c2a1e93e1b27f56dbd56ce3ba41b076aeb1a3882` (`feat(booking): integrate post-stay reviews with payment and media`)
- **Initial working tree status**: Clean of tracked modifications; one pre-existing untracked 0-byte file `psql` at repository root (left untouched). Local gitignored files present: `.env.docker.local`, `infra/postgres/01-create-service-schemas.sh.crlf.backup`, `services/*/.env`, `services/*/node_modules/`.
- **Remote baseline comparison (read-only)**:
  - `origin/main` is at `73fdfa2128e2a5d696bfdf1c699ab2bb841fbe33` (Merge PR #8); local `main` is behind at `97d507310c5371c434d22597a1b7f6c76b912417`.
  - **PR #9 status**: PR #9 (`chore/docker-local-isolated` -> `main`) is **not merged into `main` yet**. However, our local working branch **is** `chore/docker-local-isolated` (`c2a1e93`), which already contains Payment (`003_payments.sql`), Room Media (`004_room_media.sql`), Post-Stay Reviews (`005_reviews.sql`), and isolated Docker Compose (`compose.local.yaml`, `compose.backup.yaml`).
  - **Frontend (`MiroCloudFE`)**: `origin/main` is at `0b45a8c2bb298eea5cda0f98562602a65dfc14fc` (newer than `e2bcef09`), which already consumes Payment, Media, and Reviews. Therefore, `chore/docker-local-isolated` is the compatible baseline for continuing development.
- **Git constraint compliance**: No `git add`, `git commit`, `git push`, `git merge`, `git rebase`, `git checkout`, or destructive git commands were executed. All changes remain in the local working tree for Khánh to review.

### Optional Read-Only / Review Git Commands for Khánh
```powershell
git status
git diff --stat
# After reviewing changes, if integrating with main after PR #9 merges:
git fetch origin
```

---

## 2. Implementation Summary

### P0 Completed
1. **6-Role RBAC & `USER` -> `CUSTOMER` Compatibility**
   - Implemented canonical roles (`CUSTOMER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER`, `ADMIN`) plus conceptual `GUEST` in `src/config/rbac.js` across `identity-service`, `booking-service`, and `notification-service`.
   - Normalized legacy `USER` -> `CUSTOMER` in JWT verification, query filters, and DB migration (`002_rbac_profile_session.sql`).
   - Built static `ROLE_PERMISSIONS` matrix and standardized middleware (`authenticate`, `requireRole`, `requireAnyRole`, `requirePermission`, `requireOwnership`, `internalAuth`).
2. **Authentication, Session Versioning & Security Hardening**
   - Public registration strictly creates `CUSTOMER` with trimmed/lowercased email and bcryptjs cost-12 password hash.
   - Added `sv` (`session_version`) claim to issued JWTs (`1` default for legacy tokens without `sv`).
   - `identity-service` `authMiddleware` checks live DB `status`, `role`, and `session_version` when `findAuthStateById` is available; `booking-service` `identityClient.assertActive` checks `status` and `session_version` on `POST /api/v1/bookings`.
   - Added auth rate limiter (`src/middleware/rate-limit.js`, `429 RATE_LIMITED`) and safe JSON syntax / payload limit error mapping (`400 INVALID_JSON`, `413 PAYLOAD_TOO_LARGE`).
   - Fixed `notification-service/src/middleware/auth.js` bug where `status !== 'ACTIVE'` was previously not enforced on REST or WebSocket `AUTH`.
3. **User Profile & Password Security**
   - Expanded `GET /api/v1/users/me` with `phone`, `avatar_url`, `preferred_language`.
   - Added `PATCH /api/v1/users/me` with strict validation (blocks `email`, `role`, `status`, `javascript:` avatar URLs).
   - Added `PATCH /api/v1/users/me/password` (verifies current password, updates hash, increments `session_version`, logs `USER_PASSWORD_CHANGED`).
4. **User & Staff Management**
   - Upgraded `GET /api/v1/admin/users` with search (`q`), filters (`role`, `status`), safe sort whitelist, and pagination (`{ data, meta }`).
   - Added `GET /api/v1/admin/users/:id`, `PATCH /api/v1/admin/users/:id/role`, `POST /api/v1/admin/staff`, `PATCH /api/v1/admin/staff/:id`.
   - Enforced self-lock protection, self-role-demotion protection, and transactional `FOR UPDATE` protection of the last active `ADMIN`.
5. **Local/Test Migrations & Demo Seed**
   - Created `services/identity-service/db/migrations/002_rbac_profile_session.sql` and `services/notification-service/db/migrations/003_notification_indexes.sql`.
   - Upgraded `services/identity-service/scripts/seed.js` to seed idempotent demo accounts across all 6 roles (`SEED_DEMO_ACCOUNTS=true`) using env passwords, strictly blocked in `NODE_ENV=production` and non-local DB URLs, and changed admin bootstrap to `ON CONFLICT DO NOTHING` unless `SEED_ADMIN_FORCE_RESET=true` in non-prod.

### P1 Completed
1. **Super Admin Dashboard API**: `GET /api/v1/admin/dashboard` (DB-driven user/role/status/registration/audit stats + optional graceful notification unread-count lookup).
2. **Audit Logs**: `identity.audit_logs` table, sensitive-key metadata sanitizer (`src/utils/audit.js`), transactional logging on sensitive actions, and `GET /api/v1/admin/audit-logs` with filters and pagination.
3. **Notification Center Enhancements**: `GET /api/v1/notifications` filtering (`status`, `type`) and pagination (`{ data, meta: { page, limit, total, unread_count } }`), `GET /api/v1/notifications/unread-count`, `PATCH /api/v1/notifications/read-all` (per-admin isolated reads), and `CUSTOMER`/`USER` `cancelled_by` compatibility.
4. **System Settings**: `identity.system_settings` table with seeded public defaults, `GET /api/v1/settings/public`, `GET /api/v1/admin/settings`, and allow-listed `PATCH /api/v1/admin/settings`.
5. **WebSocket Hardening**: Added `maxPayload: 16KB`, `allowedOrigins` support, and active-status enforcement while preserving `USER` / `ADMIN` audiences.

### Not Implemented (Intentionally Out of Scope / Honest Limitations)
- **Out of Scope**: AI/LLM features, Google OAuth, SMTP/forgot-password, email verification, MFA, refresh token rotation, and Thạch/Hiền/Nam's business endpoints.
- **Cross-service Session Revocation Scope**: Instant token revocation is enforced on all `identity-service` routes and `POST /api/v1/bookings`; read/other routes on `booking-service` and `notification-service` remain statelessly validated within `JWT_EXPIRES_IN` (`1h`).

---

## 3. API Inventory

| Service | Method & Endpoint | Status | Auth / Permission | Frontend Compatibility |
|---|---|---|---|---|
| Identity | `POST /api/v1/auth/register` | Existing (Role -> `CUSTOMER`, rate-limited, trimmed email) | Public | Preserves `201 { data: user }` |
| Identity | `POST /api/v1/auth/login` | Existing (adds `sv` claim, rate-limited) | Public | Preserves `{ data: { access_token, token_type, expires_in } }` |
| Identity | `GET /api/v1/settings/public` | **New (P1)** | Public | Standard `{ data: settingsMap }` |
| Identity | `GET /api/v1/users/me` | Existing (adds profile fields) | JWT (`profile.read`) | Preserved + enriched |
| Identity | `PATCH /api/v1/users/me` | **New (P0)** | JWT (`profile.update`) | Snake_case matching FE `mapping.js` |
| Identity | `PATCH /api/v1/users/me/password` | **New (P0)** | JWT (`profile.update`) | Standard `{ data }` |
| Identity | `GET /api/v1/admin/users` | Modified (filters, search, sort, `meta`) | `ADMIN` (`users.read`) | Compatible with FE `asCollection` |
| Identity | `GET /api/v1/admin/users/:id` | **New (P0)** | `ADMIN` (`users.read`) | Standard `{ data }` |
| Identity | `PATCH /api/v1/admin/users/:id/status` | Modified (self/last-admin guards, audit, `sv` bump) | `ADMIN` (`users.manage`) | Preserved |
| Identity | `PATCH /api/v1/admin/users/:id/role` | **New (P0)** | `ADMIN` (`roles.manage`) | Standard `{ data }` |
| Identity | `POST /api/v1/admin/staff` | **New (P0)** | `ADMIN` (`staff.create`) | Standard `201 { data }` |
| Identity | `PATCH /api/v1/admin/staff/:id` | **New (P0)** | `ADMIN` (`staff.manage`) | Standard `{ data }` |
| Identity | `GET /api/v1/admin/dashboard` | **New (P1)** | `ADMIN` (`dashboard.read`) | Ready for Super Admin UI |
| Identity | `GET /api/v1/admin/audit-logs` | **New (P1)** | `ADMIN` (`audit.read`) | Standard `{ data, meta }` |
| Identity | `GET/PATCH /api/v1/admin/settings` | **New (P1)** | `ADMIN` (`settings.manage`) | Standard `{ data }` |
| Identity | `GET /internal/v1/users/:id/status` | Modified (adds `session_version`, normalized role) | `X-Service-Key` | Backward compatible |
| Notification | `GET /api/v1/notifications` | Modified (`status`, `type`, `page`, `limit`, `meta`) | JWT (`notifications.read`) | Compatible with FE `asCollection` |
| Notification | `GET /api/v1/notifications/unread-count` | **New (P1)** | JWT (`notifications.read`) | Ready for Header/Sidebar optimization |
| Notification | `PATCH /api/v1/notifications/read-all` | **New (P1)** | JWT (`notifications.manage`) | Ready to replace FE client-side loop |
| Notification | `PATCH /api/v1/notifications/:id/read` | Existing (`LOCKED` check fixed) | JWT (`notifications.manage`) | Preserved |
| Notification | `POST /internal/v1/events`, `WS /ws` | Modified (`LOCKED` check, `CUSTOMER` cancel, `maxPayload`) | `X-Service-Key` / WS `AUTH` | Preserves `USER`/`ADMIN` audiences |

---

## 4. Database Summary

- **New Migrations**:
  - `services/identity-service/db/migrations/002_rbac_profile_session.sql`: Migrates `USER` -> `CUSTOMER`, expands role check constraint to 6 roles, adds `phone`, `avatar_url`, `preferred_language`, `session_version`, `password_updated_at`, `last_login_at`, creates `identity.audit_logs` and `identity.system_settings` (with baseline public settings).
  - `services/notification-service/db/migrations/003_notification_indexes.sql`: Adds unread partial index and `(type, created_at DESC)` index.
- **Seed Accounts (Local/Test only)**:
  - `SEED_DEMO_ACCOUNTS=true` (when `NODE_ENV !== 'production'` and DB host is local) seeds 1 `ADMIN`, 1 `MANAGER`, 1 `RECEPTIONIST`, 1 `HOUSEKEEPING`, 1 `SUPPORT`, and 2 `CUSTOMER` accounts using env-supplied passwords with `ON CONFLICT (email) DO NOTHING`.
- **Database Safety Verification**:
  - Production Neon DB was **never** accessed or modified.
  - Verified live on isolated Docker PostgreSQL 17 (`cloudstay-local-test-postgres-1`, port `5434`): `identity.schema_migrations` (`001`, `002_rbac_profile_session.sql`), `notification.schema_migrations` (`001`, `002`, `003_notification_indexes.sql`), and all 14 tables across `identity`, `booking`, and `notification` schemas are present; `GET /api/v1/settings/public` returns all 11 seeded settings from PostgreSQL.
  - Note: `SEED_DEMO_ACCOUNTS` remained disabled in `.env.docker.local` during container boot (`admin_seed_skipped`), so live DB demo account creation can be run explicitly when desired using the PowerShell guide in `docs/local-development.md`.

---

## 5. Testing Results

| Command | Scope | PASS | FAIL | SKIP | Status |
|---|---|---|---|---|---|
| `npm run check` | Syntax check across `identity`, `booking`, `notification` | All checked files | 0 | 0 | **PASS** |
| `npm --prefix services/identity-service test` | Existing + RBAC/auth/profile/admin/seed/repo tests (in-memory fakes) | **24** | 0 | 0 | **PASS** |
| `npm --prefix services/booking-service test` | Existing booking/media/payment/review + RBAC compatibility tests (in-memory fakes) | **67** | 0 | 0 | **PASS** |
| `npm --prefix services/notification-service test` | Existing notification/WebSocket + center/security tests (in-memory fakes) | **53** | 0 | 0 | **PASS** |
| `docker compose -f compose.local.yaml --env-file .env.docker.local config --quiet` | Compose file syntax & env substitution | 1 | 0 | 0 | **PASS** |
| `docker compose -f compose.local.yaml --env-file .env.docker.local up --build -d` + `.\scripts\smoke-test.ps1` + `/ready` + `/api/v1/settings/public` | Live Docker images, PostgreSQL 17 migrations (`002`, `003`), `/health`, `/ready`, schema tables (14 tables) | All checked | 0 | 0 | **PASS** |
| Live DB run with `SEED_DEMO_ACCOUNTS=true` | Explicit local demo account seeding against live Postgres | - | - | - | **NOT EXECUTED** (verified via unit test; skipped cleanly during default compose startup) |

**Total Automated Unit/Integration Tests**: **144 PASS / 0 FAIL / 0 SKIP**.

---

## 6. Team Handoff

- **Thạch (`docs/team/THACH-BOOKING-HANDOFF.md`)**: Ready to use `CUSTOMER` auth, `requirePermission`, `requireOwnership`, and `006+` migrations; keep `bookings_no_overlap` and outbox invariants intact.
- **Hiền (`docs/team/HIEN-COMMERCE-HANDOFF.md`)**: Ready to use `PAYMENTS_*`, `PROMOTIONS_MANAGE`, `MEMBERSHIP_*`, `SERVICES_*`, `REPORTS_READ` permissions and `/internal/v1/users/:id/status`. Coordinate future outbox event types (`PAYMENT_COMPLETED`, `MEMBERSHIP_UPGRADED`, etc.) before emitting them.
- **Nam (`docs/team/NAM-OPERATIONS-HANDOFF.md`)**: Ready to use `RECEPTIONIST`, `HOUSEKEEPING`, and `MANAGER` permissions (`OPERATIONS_*`, `HOUSEKEEPING_*`, `MAINTENANCE_*`) and demo staff seed accounts.
- **Items to Align Next**: Sequential migration numbering inside `services/booking-service/db/migrations/` (`006+`) among Thạch, Hiền, and Nam, plus extending `notification-service` `eventSchema` when commerce/operations events are ready.

---

## 7. Frontend Readiness (`MiroCloudFE`)

- **Login / Register**: **Ready** (fully backward-compatible responses, trimmed email, `CUSTOMER` default).
- **Profile & Change Password**: **Ready** (`GET/PATCH /api/v1/users/me`, `PATCH /api/v1/users/me/password`).
- **Super Admin Dashboard**: **Ready** (`GET /api/v1/admin/dashboard` + `GET /api/v1/admin/audit-logs`).
- **User Management**: **Ready** (existing `adminListUsers` + `updateUserStatus` preserved; search/filter/pagination/role change ready).
- **Staff Management**: **Ready** (`POST /api/v1/admin/staff`, `PATCH /api/v1/admin/staff/:id`).
- **Notifications**: **Ready** (preserves existing REST + WS `USER`/`ADMIN` audiences; adds `/unread-count`, `/read-all`, filtering, pagination).
- **System Settings**: **Ready** (`GET /api/v1/settings/public`, `GET/PATCH /api/v1/admin/settings`).
- **Not Yet Ready in Backend**: Forgot-password/OAuth, booking/revenue charts (owned by Thạch/Hiền), and hotel operations endpoints (owned by Nam).

---

## 8. Git Diff Summary (Uncommitted Local Working Tree)

### New Files (`??`)
- `services/identity-service/db/migrations/002_rbac_profile_session.sql` — 6 roles, profile fields, `session_version`, `audit_logs`, `system_settings`.
- `services/identity-service/src/config/rbac.js` — Canonical role/permission matrix & normalization.
- `services/identity-service/src/middleware/rate-limit.js` — Auth brute-force rate limiter.
- `services/identity-service/src/utils/audit.js` — Sensitive-key sanitizer for audit metadata.
- `services/identity-service/tests/rbac-admin.test.js` — 15 new P0/P1 & security tests.
- `services/notification-service/db/migrations/003_notification_indexes.sql` — Unread & type indexes.
- `services/notification-service/src/config/rbac.js` — Service-local RBAC & role normalization.
- `services/notification-service/tests/notification-center.test.js` — 3 new notification center & security tests.
- `services/booking-service/src/config/rbac.js` — Shared RBAC foundation for Thạch/Hiền/Nam.
- `services/booking-service/tests/rbac-compatibility.test.js` — 5 new RBAC compatibility & session tests.
- `docs/audit/BACKEND-FOUNDATION-AUDIT.md`, `docs/plans/KHANH-BACKEND-IMPLEMENTATION.md`, `docs/contracts/*.md` (5 files), `docs/team/*.md` (4 files), `docs/reports/KHANH-BACKEND-REPORT.md`.

### Modified Files (`M`)
- `.env.example`, `.env.local.example` — Added optional `SEED_DEMO_*` placeholders.
- `docs/team-ownership.md`, `docs/local-development.md` — Updated for CloudStay 2.0 & PowerShell workflow.
- `services/identity-service/*` (`package.json`, `scripts/seed.js`, `src/app.js`, `src/config/env.js`, `src/middleware/{auth,error-handler}.js`, `src/repositories/user-repository.js`, `src/services/identity-service.js`, `src/controllers/identity-controller.js`, `src/routes/index.js`).
- `services/notification-service/*` (`package.json`, `src/app.js`, `src/config/env.js`, `src/middleware/{auth,error-handler}.js`, `src/repositories/notification-repository.js`, `src/services/notification-service.js`, `src/controllers/notification-controller.js`, `src/routes/index.js`, `src/realtime/notification-websocket.js`).
- `services/booking-service/*` (`package.json`, `src/middleware/{auth,error-handler}.js`, `src/services/{booking-service,service-clients}.js`, `src/controllers/booking-controller.js`).
- **Deleted Files**: None.

### Key Items for Khánh to Review
1. Migration `002_rbac_profile_session.sql` (role migration `USER -> CUSTOMER` and new tables/columns).
2. `booking-service` minimal compatibility edits (`auth.js`, `service-clients.js`, `booking-controller.js`, `booking-service.js`) to ensure no conflict with Thạch's/Nam's/Hiền's upcoming branches.
3. Merging PR #9 (`chore/docker-local-isolated`) vs keeping this work stacked on top of `chore/docker-local-isolated`.

---

## 9. Final Status: **READY**

All P0 and P1 Platform & Administration features within Khánh's scope are implemented, syntax-checked, verified with **144/144 passing automated tests**, and verified live on the isolated Docker Compose + PostgreSQL 17 stack (`compose.local.yaml`: 3 service images built, `002_rbac_profile_session.sql` & `003_notification_indexes.sql` applied, `/health` & `/ready` returning OK/ready on ports `3001`/`3002`/`3003`, and `/api/v1/settings/public` serving seeded database values).

Before pushing to GitHub, review `git diff`, exclude the untracked `psql` file at repo root, and prefer creating a dedicated feature branch (e.g., `feat/platform-rbac-admin`) from `chore/docker-local-isolated` unless intentionally bundling with PR #9.
