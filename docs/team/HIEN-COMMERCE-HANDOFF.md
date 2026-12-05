# CloudStay 2.0 — Handoff for Hiền (Commerce & Membership Module)

## 1. Owned Features & Scope
- Payments (`003_payments.sql` + `payment-service.js` baseline already in `chore/docker-local-isolated`)
- Refunds & Invoices
- Vouchers & Promotions
- Membership & Loyalty Points
- Hotel Services & Service Orders
- Revenue Statistics

## 2. Authentication, RBAC & User Identity Contract
Import from `services/booking-service/src/middleware/auth.js` and `services/booking-service/src/config/rbac.js`:
- `req.user`: `{ id: uuid, role: 'CUSTOMER'|'RECEPTIONIST'|'HOUSEKEEPING'|'SUPPORT'|'MANAGER'|'ADMIN', status: 'ACTIVE', sessionVersion: number }`
- Legacy `USER` tokens automatically normalize to `CUSTOMER`.
- **Internal User Check** (when validating a user outside JWT): call `GET ${IDENTITY_SERVICE_URL}/internal/v1/users/:id/status` with `X-Service-Key` -> returns `{ data: { id, role, status, session_version } }`.

## 3. Commerce, Membership & Manager Permissions
- `CUSTOMER`: `payments.create`, `membership.read_own`, `services.order_own`
- `RECEPTIONIST`: `payments.create`, `payments.read`, `services.manage` (desk service orders / payments)
- `MANAGER`: `payments.read`, `payments.manage`, `promotions.manage`, `membership.manage`, `services.manage`, `reports.read`
- `ADMIN`: full platform fallback
- `HOUSEKEEPING`: explicitly **denied** all `payments.*`, `membership.*`, `promotions.*`, and `reports.*` permissions.

## 4. Module Boundaries & Routes
- Suggested code folder: `services/booking-service/src/modules/commerce/`
- Suggested route prefixes: `/api/v1/payments*`, `/api/v1/refunds*`, `/api/v1/invoices*`, `/api/v1/vouchers*`, `/api/v1/promotions*`, `/api/v1/membership*`, `/api/v1/services*`, `/api/v1/reports/revenue*`.
- Migrations: coordinate sequential numbers (`006+`, e.g., `010_*.sql`) in `services/booking-service/db/migrations/`.
- Store `user_id uuid` without cross-schema FKs to `identity.users`.

## 5. Planned Notification Events
See `docs/contracts/NOTIFICATION-EVENT-CONTRACT.md` for planned event shapes (`PAYMENT_COMPLETED`, `PAYMENT_FAILED`, `MEMBERSHIP_UPGRADED`, `SERVICE_ORDER_UPDATED`). Before emitting them from `booking.outbox_events`, coordinate a PR to extend the `CHECK (event_type IN ...)` constraint in `booking` and `eventSchema` in `notification-service`.
