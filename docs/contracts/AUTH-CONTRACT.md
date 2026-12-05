# CloudStay 2.0 — Authentication & Session Contract

## 1. JWT Claims Contract

All access tokens are signed using `HS256` with `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, and `JWT_EXPIRES_IN` (default `1h`).

| Claim | Type | Required | Description |
|---|---|---|---|
| `sub` | `string` (UUID) | Yes | User ID (`identity.users.id`). |
| `role` | `string` | Yes | Canonical uppercase account role (`CUSTOMER`, `RECEPTIONIST`, `HOUSEKEEPING`, `SUPPORT`, `MANAGER`, `ADMIN`). Legacy `USER` tokens are normalized to `CUSTOMER` at verification time. |
| `status` | `string` | Yes | Account status (`ACTIVE` or `LOCKED`). Tokens with non-`ACTIVE` status are rejected (`403 ACCOUNT_LOCKED`). |
| `sv` | `number` | Recommended | Monotonic integer `session_version` (default `1` for legacy tokens without `sv`). Incremented on password change, role change, or account lock. |
| `iss` | `string` | Yes | Must match `JWT_ISSUER`. |
| `aud` | `string` | Yes | Must match `JWT_AUDIENCE`. |
| `exp` | `number` | Yes | Expiration timestamp. |

---

## 2. Authentication Headers

- **Public/User/Staff APIs**: `Authorization: Bearer <access_token>`
- **Internal Service-to-Service APIs**: `X-Service-Key: <INTERNAL_SERVICE_KEY>` (constant-time `crypto.timingSafeEqual` verification)
- **Request Tracing**: `X-Request-Id` (`^[A-Za-z0-9._-]{1,128}$`, generated as UUID if omitted/invalid, echoed in response header and error `request_id`).

---

## 3. Session Revocation & Cross-Service Consistency

- **`identity-service`**: Enforces immediate database-backed validation on every authenticated request (`authMiddleware` queries `id, role, status, session_version`). Locking an account, changing a role, or changing a password increments `session_version` and immediately revokes old tokens (`401 SESSION_REVOKED` or `403 ACCOUNT_LOCKED`) on all `identity-service` routes.
- **`booking-service`**:
  - `POST /api/v1/bookings` synchronously verifies live `status` and `session_version` against `identity-service` `GET /internal/v1/users/:id/status`.
  - Other `booking-service` routes verify JWT signature, `iss`, `aud`, `exp`, valid `role`, and `status === 'ACTIVE'` statelessly (bounded by `JWT_EXPIRES_IN`, default `1h`).
- **`notification-service`**:
  - Both REST (`/api/v1/notifications*`) and WebSocket (`/ws` `AUTH`) verify JWT signature, `iss`, `aud`, `exp`, valid `role`, and `status === 'ACTIVE'` statelessly (bounded by `JWT_EXPIRES_IN`).
- **Scope Honesty**: Full instant cross-service revocation across every read endpoint in `booking-service` and `notification-service` is **not** claimed in this phase; revocation outside `identity-service` and `POST /api/v1/bookings` is bounded by `JWT_EXPIRES_IN` (`1h`).

---

## 4. Legacy `USER` -> `CUSTOMER` Compatibility

1. Migration `services/identity-service/db/migrations/002_rbac_profile_session.sql` updates existing `role = 'USER'` rows to `'CUSTOMER'` and changes the table default to `'CUSTOMER'`.
2. `normalizeRole(role)` across `identity-service`, `booking-service`, and `notification-service` maps `'USER'` (case-insensitive) to `'CUSTOMER'` on JWT verification and query filters.
3. Legacy tokens signed with `{ role: 'USER', status: 'ACTIVE' }` without `sv` default to `sv = 1`, continuing to work seamlessly as `CUSTOMER` until expired or revoked (`session_version > 1`).

---

## 5. Identity Endpoints Specification (Implemented)

### `POST /api/v1/auth/register`
- **Auth**: Public (rate-limited)
- **Request Body** (`.strict()`): `{ "email": "string", "password": "string (8..72)", "full_name": "string (2..100)" }`
- **Success (`201`)**: `{ "data": { "id", "email", "full_name", "phone", "avatar_url", "preferred_language", "role": "CUSTOMER", "status": "ACTIVE", "created_at", "updated_at" } }`
  - Note: Intentionally does NOT issue an access token (`MiroCloudFE` handles `requiresLogin: true`).
- **Errors**: `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`, `429 RATE_LIMITED`
- **Rules**: Email trimmed & lowercased; password hashed with `bcryptjs` cost 12; public registration strictly creates `CUSTOMER`.

### `POST /api/v1/auth/login`
- **Auth**: Public (rate-limited)
- **Request Body** (`.strict()`): `{ "email": "string", "password": "string (1..72)" }`
- **Success (`200`)**: `{ "data": { "access_token": "...", "token_type": "Bearer", "expires_in": "1h" } }`
- **Errors**: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `403 ACCOUNT_LOCKED`, `429 RATE_LIMITED`

### `GET /api/v1/users/me`
- **Auth**: JWT (`profile.read`)
- **Success (`200`)**: `{ "data": { "id", "email", "full_name", "phone", "avatar_url", "preferred_language", "role", "status", "created_at", "updated_at" } }`
- **Errors**: `401 AUTH_REQUIRED | INVALID_TOKEN | SESSION_REVOKED`, `403 ACCOUNT_LOCKED`

### `PATCH /api/v1/users/me`
- **Auth**: JWT (`profile.update`)
- **Request Body** (`.strict()`, >= 1 field): `{ "full_name"?, "phone"?: string|null, "avatar_url"?: http/https URL|null, "preferred_language"?: "vi"|"en" }`
- **Success (`200`)**: `{ "data": <updated user> }`
- **Errors**: `400 VALIDATION_ERROR` (rejects `email`, `role`, `status`, `javascript:` URLs), `401`, `403`

### `PATCH /api/v1/users/me/password`
- **Auth**: JWT (`profile.update`, rate-limited)
- **Request Body** (`.strict()`): `{ "current_password": "string", "new_password": "string (8..72)" }`
- **Success (`200`)**: `{ "data": { "updated": true, "reauthentication_required": true } }`
- **Errors**: `400 VALIDATION_ERROR`, `401 INVALID_CURRENT_PASSWORD`, `403 ACCOUNT_LOCKED`, `429 RATE_LIMITED`
- **Rules**: Increments `session_version` (invalidating old tokens) and writes `USER_PASSWORD_CHANGED` audit log.

### `GET /internal/v1/users/:id/status`
- **Auth**: `X-Service-Key` (`internalAuth`)
- **Success (`200`)**: `{ "data": { "id", "role", "status", "session_version" } }`
- **Errors**: `400 VALIDATION_ERROR`, `401 INVALID_SERVICE_KEY`, `404 USER_NOT_FOUND`

### Not Implemented in This Phase
Google OAuth, SMTP forgot-password, email verification, MFA, and refresh token rotation are intentionally out of scope.
