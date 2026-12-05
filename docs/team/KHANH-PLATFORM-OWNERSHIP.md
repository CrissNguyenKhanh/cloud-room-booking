# CloudStay 2.0 — Platform & Administration Ownership (Khánh)

## 1. Owned Scope
- **`identity-service` (`services/identity-service`)**:
  - Authentication (`/api/v1/auth/register`, `/api/v1/auth/login`)
  - 6-role RBAC (`CUSTOMER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER`, `ADMIN`) + conceptual `GUEST` + legacy `USER` compatibility
  - Session versioning & DB-backed token revocation within `identity-service` + `/internal/v1/users/:id/status`
  - User Profile & Password Security (`/api/v1/users/me`, `/api/v1/users/me/password`)
  - User & Staff Management (`/api/v1/admin/users*`, `/api/v1/admin/staff*`)
  - Super Admin Dashboard (`/api/v1/admin/dashboard`)
  - Audit Logs (`/api/v1/admin/audit-logs`)
  - System Settings (`/api/v1/settings/public`, `/api/v1/admin/settings`)
  - Local/test migrations (`002_rbac_profile_session.sql`) & safe demo seed (`scripts/seed.js`)
- **`notification-service` (`services/notification-service`)**:
  - Notification Center (`/api/v1/notifications`, `/api/v1/notifications/unread-count`, `/api/v1/notifications/read-all`, `/api/v1/notifications/:id/read`)
  - WebSocket `/ws` realtime signals (`USER` / `ADMIN` audiences)
  - Indexes (`003_notification_indexes.sql`), active-account enforcement, `CUSTOMER`/`USER` compatibility
- **Shared Backend Foundation**:
  - Standardized RBAC modules (`src/config/rbac.js`, `src/middleware/auth.js`) across all 3 services
  - API contracts (`docs/contracts/*`) and team handoff docs (`docs/team/*`)

## 2. Explicit Non-Goals (Out of Scope)
- No AI / LLM / chatbot / recommendation engine
- No Google OAuth, SMTP forgot-password, email verification, or MFA
- No implementation of Thạch's, Hiền's, or Nam's business logic
- No Kubernetes, Kafka, RabbitMQ, Redis, or external API Gateway
