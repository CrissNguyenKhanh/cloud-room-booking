# Implementation Plan: 004 Service Order Management

**Branch** `codex/004-service-order-management` · **Spec** [spec.md](spec.md).

## Summary
Booking/Commerce quản lý lifecycle bằng version và audit append-only. BE checkpoint `9a2764d`, FE `ed869f3`, Windows Node/npm.

## Technical Context
Express/PG/Zod, React/Vite, Supertest/Vitest. Mở rộng bảng 003 bằng 008. SQL giữ đúng schema, JWT hiện có, UI admin styles hiện tại. Hai loại list phân trang, staff detail, POST transition và own receipt.

## Constitution Check
Schema/ownership, versioned SQL, `/api/v1`, error/trace, no cross-service SQL, no DB chung. Không phát event hoặc cập nhật booking/payment. Snapshot 006/007 không sửa. Test local trước khi nghiệm thu thật.

## Project Structure
BE `services/booking-service/src/modules/commerce/service-order-management*.js`, app/router và migration/test. FE `src/pages/ServiceOrderManagementPage.jsx` và `src/pages/MyServiceOrdersPage.jsx`, adapter và H12/003 navigation. Runtime docs ở feature folder.

## Phase 0 · Research
[Research](research.md) ghi auth, locking, CTE, UI và notification dependency.

## Phase 1 · Design
[Model](data-model.md) · [Contract](contracts/service-order-management.md) · [Quickstart](quickstart.md). State transition riêng thay generic CRUD. Giữ index version/key và actor metadata. Fixture DB opt-in khi có grant.

## Complexity Tracking
Không có dependency package, services hoặc job mới.
