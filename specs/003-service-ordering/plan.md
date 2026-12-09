# Implementation Plan: 003 Service Ordering

**Branch** `codex/003-service-ordering` · **Spec** [spec.md](spec.md) · **Date** 2026-12-06

## Summary

Thêm một module own ordering trong Booking Service và luồng chọn → xác nhận → kết quả trên catalog CloudStay. Dùng transaction PostgreSQL và retry cùng intent đã lưu. Baseline BE `278e667bfedce024613f00bf5df5510f49226b02`, FE `89e4410301b5f269e1d4113143dea96d9651ee0e`.

## Technical Context

Windows Node/npm, Express 5, PostgreSQL, JWT, Zod, Supertest; React/Vite, Router, Vitest. Sử dụng pool/transaction Booking, H12 catalog, danh sách booking own có phân trang, API client và ProtectedRoute. Đích PostgreSQL riêng chưa được cấp. Kết quả runtime không thể thay bằng fake. [Research](research.md)

## Constitution Check

Cùng Booking Service/schema; API v1, envelope và request ID hiện tại; versioned SQL và không cross-schema FK. Không chạm H02/payment, Identity, Notification, room totals và outbox. Đặc tả, contract, data model và test trace có trước code. Chỉ chạy ghi DB khi được cấp lab riêng. Số migration 007 tạm, không renumber lịch sử.

## Project Structure

- **BE** `services/booking-service/src/modules/commerce/service-order-*.js`, app/router, `db/migrations/007_service_orders.sql` và test HTTP/PG.
- **FE** H12 card/page, router, adapter `src/api/http/serviceOrders.js`, trang đặt/xác nhận và storage trong module services.
- **Hồ sơ** `specs/003-service-ordering/`, hai worktree; các quyết định nội bộ ghi [decisions](decisions.md).

## Phase 0 · Research

Xác định quy tắc thiếu trong baseline, kiểm Platform matrix, khóa PostgreSQL và luồng/session FE với các nghiên cứu song song do Spec Kit điều phối. Ghi quyết định và lựa chọn ở [research](research.md).

## Phase 1 · Design

[Data model](data-model.md) · [HTTP contract](contracts/service-order-http.md) · [Quickstart](quickstart.md)

- Transaction dùng cùng booking row lock với cancel, sau đó service row FOR SHARE. Đọc replay sớm và kiểm lại sau booking lock. Conditional INSERT chốt ngày bằng clock DB. Nếu conflict unique, đọc lại bằng câu SELECT riêng.
- Reuse JWT middleware Booking. Guard riêng Commerce áp quyền tương ứng Platform; owner check vẫn ở truy vấn.
- FE lọc booking checkout theo ngày khách sạn và giữ phân trang. Capture confirmation, lưu intent rồi POST. Retry giữ nguyên payload kể cả sau dữ liệu thay đổi. GET own xác nhận sau reload.

## Complexity Tracking

Không thêm service, dependency, checkout tự động, index ngoài constraint cần thiết hay giao tiếp liên service mới. `007` chỉ dùng trên nhánh phát triển.
