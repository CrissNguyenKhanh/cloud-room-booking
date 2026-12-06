# Implementation Plan: 005 Service Administration

**Spec** [spec.md](spec.md) · Branch `codex/005-service-administration`.

## Summary
Từ 004 BE f54a227 và FE 07cff98, bổ sung catalog admin Booking/Commerce. Data source là bảng H12, giữ contract public và luồng orders.

## Technical Context
Node.js/npm Windows, PostgreSQL, Express/Zod, JWT, React/Vite/Vitest. Không đổi dependencies. Migration 009 để bổ sung khóa version và metadata.

## Constitution Check
Cùng Booking/schema, SQL migration riêng, không cross-service FK và không thay payments/booking/outbox. API v1/envelope/trace; no-store với staff. Không ghi DB chung.

## Project Structure
BE `services/booking-service/src/modules/commerce/service-catalog-admin*.js`, bổ sung app/router, `db/migrations/009_service_catalog_administration.sql`. FE `src/pages/ServiceCatalogAdminPage.jsx`, API adapter và navigation.

## Phase 0 · Research
[Research](research.md) đi sâu scope RBAC, locking, dữ liệu ảnh, UI và runtime.

## Phase 1 · Design
[Data model](data-model.md) · [API contract](contracts/service-administration.md) · [Quickstart](quickstart.md).

## Complexity Tracking
Không thêm microservice, audit table, image upload hay worker. Mọi test runtime đợi lab.
