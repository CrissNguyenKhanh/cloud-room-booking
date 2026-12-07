# CloudStay 2.0 — Handoff for Nam (Hotel Operations Module)

## 1. Owned Features & Scope
- Receptionist workflows (Check-in, Check-out, Stay Management)
- Housekeeping tasks & status
- Maintenance tickets & Room Operational Status
- Hotel Operations Dashboard

## 2. Staff Authentication & Operations RBAC
Use `services/booking-service/src/middleware/auth.js` and `services/booking-service/src/config/rbac.js`:
- **Receptionist (`RECEPTIONIST`)**: `operations.read`, `operations.checkin`, `operations.checkout`, `bookings.read`, `bookings.manage`, `housekeeping.read`, `payments.read`, `payments.create`, `services.manage`
- **Housekeeping (`HOUSEKEEPING`)**: `housekeeping.read`, `housekeeping.update`, `maintenance.read`, `maintenance.create`, `rooms.read` (blocked from `payments.*`, `bookings.*`, `users.*`, `reports.*`)
- **Manager (`MANAGER`)**: `operations.*`, `housekeeping.*` (including `housekeeping.assign`), `maintenance.*`, `rooms.manage`, `bookings.manage`, `reports.read` (cannot access `/api/v1/admin/users`, `/api/v1/admin/staff`, `/api/v1/admin/settings`, or `/api/v1/admin/audit-logs`)
- **Middleware usage example**:
  ```js
  router.post(
    '/api/v1/operations/stays/:bookingId/check-in',
    auth,
    requirePermission(PERMISSIONS.OPERATIONS_CHECKIN),
    asyncHandler(operationsController.checkIn),
  );
  ```

## 3. Demo Staff Accounts for Local Testing
Seeded locally via `identity-service` (`SEED_DEMO_ACCOUNTS=true` + env passwords):
- `manager@cloudstay.local` (`MANAGER`)
- `receptionist@cloudstay.local` (`RECEPTIONIST`)
- `housekeeping@cloudstay.local` (`HOUSEKEEPING`)

## 4. Module Boundaries & Planned Notification Events
- Suggested code folder: `services/booking-service/src/modules/operations/`
- Suggested route prefixes: `/api/v1/operations/*`, `/api/v1/housekeeping/*`, `/api/v1/maintenance/*`
- Keep `user_id` / `assigned_to` / `actor_id` as plain `uuid` columns (no FK to `identity.users`).
- Planned operations notification events (`CHECK_IN_COMPLETED`, `CHECK_OUT_COMPLETED`, `HOUSEKEEPING_TASK_ASSIGNED`, `ROOM_READY`) are specified in `docs/contracts/NOTIFICATION-EVENT-CONTRACT.md` for coordination when extending `notification-service` and `booking.outbox_events`.
