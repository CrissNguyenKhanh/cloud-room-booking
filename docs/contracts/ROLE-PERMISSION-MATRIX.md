# CloudStay 2.0 — Role & Permission Matrix

## 1. Role Definitions

| Role | DB Account? | Description |
|---|---|---|
| `GUEST` | No | Unauthenticated visitor on public endpoints. |
| `CUSTOMER` | Yes (default) | Registered customer (`USER` legacy rows/tokens map to `CUSTOMER`). |
| `RECEPTIONIST` | Yes (staff) | Front desk staff: check-in, check-out, stays, desk payments/bookings. |
| `HOUSEKEEPING` | Yes (staff) | Room attendants: housekeeping status, task updates, maintenance reports. |
| `SUPPORT` | Yes (staff) | Customer support specialist: read-only user/booking context + support workflows. |
| `MANAGER` | Yes (staff) | Hotel manager: rooms, bookings, payments, promotions, membership, services, operations, housekeeping assignment, reports. Cannot manage platform ADMINs, staff roles, system settings, or audit logs. |
| `ADMIN` | Yes (platform) | Super Admin: full platform administration (users, staff creation, roles, system settings, audit logs, super admin dashboard) + platform fallback. |

---

## 2. Permission Matrix

> Legend: **Implemented** = enforced in running endpoints today. **Contract** = defined in `src/config/rbac.js` across services for module owners (Thạch, Hiền, Nam) to enforce when building their routes.

| Permission | Domain Group | Status | `GUEST` | `CUSTOMER` | `RECEPTIONIST` | `HOUSEKEEPING` | `SUPPORT` | `MANAGER` | `ADMIN` |
|---|---|---|---|---|---|---|---|---|---|
| `profile.read` | PROFILE | Implemented | - | Yes | Yes | Yes | Yes | Yes | Yes |
| `profile.update` | PROFILE | Implemented | - | Yes | Yes | Yes | Yes | Yes | Yes |
| `users.read` | USERS | Implemented (Admin) / Contract (Staff) | - | - | - | - | Yes | Yes | Yes |
| `users.manage` | USERS | Implemented | - | - | - | - | - | - | Yes |
| `staff.create` | STAFF | Implemented | - | - | - | - | - | - | Yes |
| `staff.manage` | STAFF | Implemented | - | - | - | - | - | - | Yes |
| `roles.manage` | ROLES | Implemented | - | - | - | - | - | - | Yes |
| `dashboard.read` | DASHBOARD | Implemented | - | - | - | - | - | - | Yes |
| `audit.read` | AUDIT | Implemented | - | - | - | - | - | - | Yes |
| `settings.read_public` | SETTINGS | Implemented | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `settings.manage` | SETTINGS | Implemented | - | - | - | - | - | - | Yes |
| `notifications.read` | NOTIFICATIONS | Implemented | - | Yes | Yes | Yes | Yes | Yes | Yes |
| `notifications.manage` | NOTIFICATIONS | Implemented | - | Yes | Yes | Yes | Yes | Yes | Yes |
| `rooms.read` | ROOMS | Implemented | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `rooms.manage` | ROOMS | Contract (`ADMIN` live today) | - | - | - | - | - | Yes | Yes |
| `bookings.create` | BOOKINGS | Contract | - | Yes | - | - | - | - | Yes |
| `bookings.read_own` | BOOKINGS | Contract | - | Yes | - | - | - | - | Yes |
| `bookings.read` | BOOKINGS | Contract | - | - | Yes | - | Yes | Yes | Yes |
| `bookings.manage` | BOOKINGS | Contract (`ADMIN` live today) | - | - | Yes | - | - | Yes | Yes |
| `payments.create` | PAYMENTS | Contract | - | Yes | Yes | - | - | - | Yes |
| `payments.read` | PAYMENTS | Contract | - | - | Yes | - | - | Yes | Yes |
| `payments.manage` | PAYMENTS | Contract | - | - | - | - | - | Yes | Yes |
| `promotions.manage` | PROMOTIONS | Contract | - | - | - | - | - | Yes | Yes |
| `membership.read_own` | MEMBERSHIP | Contract | - | Yes | - | - | - | - | Yes |
| `membership.manage` | MEMBERSHIP | Contract | - | - | - | - | - | Yes | Yes |
| `services.order_own` | SERVICES | Contract | - | Yes | - | - | - | - | Yes |
| `services.manage` | SERVICES | Contract | - | - | Yes | - | - | Yes | Yes |
| `operations.read` | OPERATIONS | Contract | - | - | Yes | - | - | Yes | Yes |
| `operations.checkin` | OPERATIONS | Contract | - | - | Yes | - | - | Yes | Yes |
| `operations.checkout` | OPERATIONS | Contract | - | - | Yes | - | - | Yes | Yes |
| `housekeeping.read` | HOUSEKEEPING | Contract | - | - | Yes | Yes | - | Yes | Yes |
| `housekeeping.update` | HOUSEKEEPING | Contract | - | - | - | Yes | - | Yes | Yes |
| `housekeeping.assign` | HOUSEKEEPING | Contract | - | - | - | - | - | Yes | Yes |
| `maintenance.read` | MAINTENANCE | Contract | - | - | - | Yes | - | Yes | Yes |
| `maintenance.create` | MAINTENANCE | Contract | - | - | - | Yes | - | - | Yes |
| `maintenance.manage` | MAINTENANCE | Contract | - | - | - | - | - | Yes | Yes |
| `reviews.manage` | REVIEWS | Contract (`ADMIN` live today) | - | - | - | - | - | Yes | Yes |
| `support.manage` | SUPPORT | Contract | - | - | - | - | Yes | Yes | Yes |
| `reports.read` | REPORTS | Contract | - | - | - | - | - | Yes | Yes |

---

## 3. Standardized Middleware Helpers

Available identically in `services/identity-service/src/middleware/auth.js`, `services/booking-service/src/middleware/auth.js`, and `services/notification-service/src/middleware/auth.js` (note: `booking-service` and `notification-service` verify JWTs statelessly; `identity-service` additionally checks DB `session_version`):

- `authenticate` / `authMiddleware(config, repository?)`: Verifies JWT, normalizes `USER` -> `CUSTOMER`, enforces `status === 'ACTIVE'`, attaches `req.user = { id, role, status, sessionVersion }`.
- `requireRole(role)`: Enforces single normalized role (`403 FORBIDDEN`).
- `requireAnyRole(roles)`: Enforces membership in role array (`403 FORBIDDEN`).
- `requirePermission(permission)`: Enforces static permission lookup from `ROLE_PERMISSIONS` (`403 FORBIDDEN`).
- `requireOwnership(resolveOwnerId, { allowRoles })`: Ensures `req.user.id === ownerId` unless `req.user.role` is in `allowRoles` (`403 FORBIDDEN`). (In `identity-service` and `booking-service`; `notification-service` enforces ownership in repository SQL).
- `internalAuth(config)`: Validates `X-Service-Key` using constant-time comparison (`401 INVALID_SERVICE_KEY`).

---

## 4. Security Invariants

1. **Default Deny**: Unknown or missing `role` in JWT is rejected with `401 INVALID_TOKEN`.
2. **Self-Protection & Last-Admin Protection**: `ADMIN` cannot lock themselves, cannot self-demote from `ADMIN`, and cannot lock/demote the last active `ADMIN` (`409 SELF_LOCK_FORBIDDEN` / `409 SELF_ROLE_CHANGE_FORBIDDEN` / `409 LAST_ADMIN_PROTECTED`).
3. **Housekeeping Isolation**: `HOUSEKEEPING` has zero `payments.*`, `users.*`, `bookings.*`, or `membership.*` permissions.
4. **Manager Isolation**: `MANAGER` has zero `users.manage`, `staff.*`, `roles.manage`, `settings.manage`, `audit.read`, or `dashboard.read` permissions and receives `403 FORBIDDEN` on `/api/v1/admin/*` platform routes.
