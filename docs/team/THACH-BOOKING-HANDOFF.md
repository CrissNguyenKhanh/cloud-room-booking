# CloudStay 2.0 — Handoff for Thạch (Customer & Booking Module)

## 1. Owned Features & Scope
- Room Management, Room Search, Room Availability
- Booking & Booking History
- Wishlist
- Post-Stay Reviews
- Room Media & Room Amenities

## 2. Authentication & RBAC Available in `booking-service`
Import directly from `services/booking-service/src/middleware/auth.js` and `services/booking-service/src/config/rbac.js`:
- `authMiddleware(config)` (alias `authenticate`) — validates JWT (`HS256`, `iss`, `aud`, `exp`), normalizes legacy `USER` -> `CUSTOMER`, enforces `status === 'ACTIVE'`, sets `req.user = { id, role, status, sessionVersion }`.
- `requirePermission(PERMISSIONS.ROOMS_MANAGE)` — allows `MANAGER` and `ADMIN` (when migrating `/api/v1/admin/rooms` or adding `/api/v1/rooms` management).
- `requirePermission(PERMISSIONS.BOOKINGS_CREATE)` / `PERMISSIONS.BOOKINGS_READ_OWN` — allows `CUSTOMER` and `ADMIN`.
- `requireOwnership(resolveOwnerId, { allowRoles: [ROLES.MANAGER, ROLES.ADMIN] })` — verifies `req.user.id === ownerId`.

## 3. Customer & Booking Permissions Contract
- `GUEST`: `rooms.read`, `settings.read_public`
- `CUSTOMER` (including legacy `USER` JWTs): `rooms.read`, `bookings.create`, `bookings.read_own`, `profile.read`, `profile.update`
- `MANAGER` / `ADMIN`: `rooms.manage`, `bookings.read`, `bookings.manage`, `reviews.manage`

## 4. Module Boundaries & Database Rules
- All new schema changes belong in `services/booking-service/db/migrations/` starting at `006_*.sql` (coordinate numbers with Hiền and Nam).
- Never create SQL foreign keys referencing `identity.users(id)`. Store `user_id uuid NOT NULL` and verify user active status/session via `identityClient.assertActive(userId, requestId, sessionVersion)` where needed.
- Preserve PostgreSQL `bookings_no_overlap` (`btree_gist`), `Idempotency-Key` protection, and `booking.outbox_events`.

## 5. Notification Event Format
- `BOOKING_CREATED` and `BOOKING_CANCELLED` are live via `booking.outbox_events` -> `OutboxDispatcher` -> `notification-service`.
- For `BOOKING_CANCELLED`, continue emitting `cancelled_by: 'USER' | 'ADMIN'` (or `'CUSTOMER'`); `notification-service` maps both `'USER'` and `'CUSTOMER'` to `admin_visible: true`.
- Planned future event `BOOKING_UPDATED` is documented in `docs/contracts/NOTIFICATION-EVENT-CONTRACT.md` (not yet enabled in `notification-service` schema validation).
