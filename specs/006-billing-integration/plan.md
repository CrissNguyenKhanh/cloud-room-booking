# Implementation plan · Billing Integration

**Branch** `codex/006-billing-integration` · **Spec** [006](spec.md) · **Baseline** [audit](baseline-audit.md).

## Summary

Read-only financial projection in Booking Service Commerce. Private owner and staff APIs under the Commerce payments namespace. Reuse current Booking Result/My Bookings and staff service order/admin booking navigation. Add no settlement or checkout flow.

## Technical context

Node.js 24, Express, pg, Zod, PostgreSQL 17 lab. React/Vite and Vitest. Local Windows/npm and CI Chromium. Booking, payment and service order schemas existing. Booking Service runs independently.

## Constitution check

Compliance with I–X for internal development. No service boundary, shared contract or workflow checkout mutation. One PostgreSQL statement and constraints preserve data consistency. No DDL or cross-schema calls. Since public paths are additive, integration approval is still recorded separately for Platform/Operations/team. Unit, HTTP, PostgreSQL and browser evidence are tracked per task, together with exact Git SHA.

## Design

- Backend `src/modules/commerce/booking-billing.js` owns the query and money rules. Bound parameters use booking ID and optional owner ID. SQL emits exact text for bigint inputs. Project only relevant fields and sort each service line deterministically.
- GET reads booking, successful payment and completed orders using a single statement snapshot. Apply maximum safe VND check before JSON. The summary shares no write path with existing payments or order transitions.
- Staff authorization mirrors Platform grants from the handoff within these two Commerce routes. Keep existing role-check behavior for unrelated routes. No broad permission or default staff override of ownership.
- FE adapter validates the typed envelope and safe money fields; view uses formatted authoritative amounts. Booking detail refreshes summary when confirmed payment status changes. Staff opens a protected view from a Booking Service record. Include no-store and session-scoped results.
- Local verify syntax, BE full, FE full and real build. Lab verifies all reruns, 44 prior cases and 006 data/auth/lock/browser cases from [test matrix](test-matrix.md).

[Data model](data-model.md) · [API](contracts/billing-http.md) · [Decisions](research.md) · [Quickstart](quickstart.md)
