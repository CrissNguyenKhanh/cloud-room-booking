# CloudStay 2.0 — Service & Module Boundaries

## 1. Service Ownership

| Service | Schema | Owner(s) | Responsibility |
|---|---|---|---|
| `identity-service` (`:3001`) | `identity` | **Khánh** | Auth, RBAC, User Profile, User/Staff Management, Super Admin Dashboard (identity stats), Audit Logs, System Settings, Internal user status lookup |
| `notification-service` (`:3003`) | `notification` | **Khánh** | Internal event ingestion, deduplication, Notification Center REST API, per-admin read receipts, WebSocket `/ws` realtime signals |
| `booking-service` (`:3002`) | `booking` | **Thạch, Hiền, Nam** (Shared RBAC middleware owned by Khánh) | Rooms, Search, Availability, Bookings, Media, Reviews, Payments, Future Commerce & Operations modules |

---

## 2. Booking Service Extension Points (Parallel Development Without Conflicts)

To prevent merge conflicts among Thạch, Hiền, and Nam inside `services/booking-service`, use clean module namespaces and route prefixes:

| Member | Module Domain | Recommended Code Folder (`services/booking-service/src/modules/` or controllers/services) | Route Namespace | Migration Sequence Ownership |
|---|---|---|---|---|
| **Thạch** | Customer & Booking (Rooms, Search, Availability, Bookings, History, Wishlist, Reviews, Room Media, Amenities) | `rooms/`, `bookings/`, `reviews/`, `media/` (existing controllers/services) | `/api/v1/rooms*`, `/api/v1/bookings*`, `/api/v1/reviews*`, `/api/v1/wishlist*` | Coordinate `006+` with Hiền & Nam (e.g. `006_wishlist_amenities.sql`) |
| **Hiền** | Commerce & Membership (Payments, Refunds, Invoices, Vouchers, Promotions, Membership, Loyalty Points, Hotel Services, Service Orders, Revenue Stats) | `commerce/` (extend `payment-service.js`) | `/api/v1/payments*`, `/api/v1/refunds*`, `/api/v1/invoices*`, `/api/v1/vouchers*`, `/api/v1/promotions*`, `/api/v1/membership*`, `/api/v1/services*`, `/api/v1/manager/revenue*` | Coordinate `006+` (e.g. `010_commerce_membership.sql` or agreed PR numbering) |
| **Nam** | Hotel Operations (Receptionist, Check-in/Check-out, Stays, Housekeeping, Maintenance, Room Operational Status, Operations Dashboard) | `operations/` | `/api/v1/operations/*`, `/api/v1/housekeeping/*`, `/api/v1/maintenance/*` | Coordinate `006+` (e.g. `020_hotel_operations.sql` or agreed PR numbering) |

---

## 3. Hard Architecture Boundaries

1. **No Cross-Service Runtime Imports**: Each `Dockerfile` builds only its own `services/<service>/` directory. Never import files across `services/*`.
2. **No Cross-Schema Foreign Keys**: Store `user_id uuid` (or `actor_id uuid`) as plain UUIDs in `booking` and `notification`; verify user status over HTTP `/internal/v1/users/:id/status` when required.
3. **No Direct Cross-Schema SQL**: `identity-service` never queries `booking.*` or `notification.*` directly. Super Admin Dashboard aggregates identity metrics locally and optionally calls `notification-service` via HTTP (`GET /api/v1/notifications/unread-count`).
4. **Booking Core Integrity**: Keep PostgreSQL `bookings_no_overlap` (`btree_gist`), transactional idempotency, and transactional outbox (`booking.outbox_events`) inside `booking-service`.
5. **Out-of-Scope Boundaries**: Do NOT add AI/LLM integrations, message brokers (Kafka/RabbitMQ), Redis, Kubernetes, or API Gateways in this phase.
