# Bàn giao Commerce & Membership

Commerce nằm trong Booking Service và schema `booking`. Identity phát hành JWT, cung cấp role/session và quản lý nhân viên. Notification nhận sự kiện Booking qua internal HTTP. FE React/Vite triển khai tách repo, gọi /api/v1 của từng service. Render, Cloudflare Pages và PostgreSQL dùng các tài nguyên staging đã được nhóm phân quyền. [Roadmap 001–014](../../docs/commerce-membership-roadmap.md) · [Truy vết 014](test-matrix.md) · [Migration map](migration-reconciliation.md).

## ERD Commerce

```mermaid
erDiagram
  ROOMS ||--o{ BOOKINGS : contains
  BOOKINGS ||--o{ PAYMENTS : attempts
  PAYMENTS ||--o| REFUNDS : full_refund
  PAYMENTS ||--o{ INVOICES : documents
  REFUNDS ||--o| INVOICES : adjustment
  BOOKINGS ||--o{ SERVICE_ORDERS : incurs
  HOTEL_SERVICES ||--o{ SERVICE_ORDERS : snapshots
  MEMBERSHIPS ||--o{ LOYALTY_POINT_TRANSACTIONS : ledger
  PAYMENTS ||--o{ LOYALTY_POINT_TRANSACTIONS : source
  PROMOTIONS ||--o{ VOUCHERS : allows
  PROMOTIONS o|--o{ BOOKINGS : pricing_snapshot
  VOUCHERS o|--o{ BOOKINGS : redeemed
  BOOKINGS ||--o{ STAYS : operations_candidate
```

ID người dùng do Identity sở hữu. Booking giữ UUID tham chiếu nghiệp vụ qua contract. Revenue đọc Payment/Refund/Booking/Service Orders; invoice và điểm là công việc đối chiếu riêng.

## API inventory và role

| API /api/v1 | Policy thực tế cần duy trì |
| --- | --- |
| GET /services, /promotions | Public, chỉ catalog/promotion được phép công khai. Voucher riêng cần quote xác thực. |
| POST /promotions/quote, /bookings, /bookings/:id/payments | Checkout, customer booking và payment theo ownership. Candidate dùng payments.create cho POST payments. |
| GET /bookings/:id/payment, /payments/bookings/:id/summary | Snapshot của chủ booking. |
| GET /payments/staff/bookings/:id/summary, /refunds/staff/payments, /invoices/staff/payments, /invoices/staff/:id | payments.read cho RECEPTIONIST, MANAGER, ADMIN, cộng các policy riêng của handler. |
| POST /refunds/staff/payments/:id, /invoices/staff/payments/:id | payments.manage cho MANAGER/ADMIN. Giữ idempotency và policy eligibility. |
| GET /refunds/me/bookings/:id, /invoices/me, /invoices/me/:id | Khách đọc dữ liệu của mình. |
| GET /membership/me, /membership/me/loyalty | membership.read_own, CUSTOMER/USER và ADMIN fallback nội bộ. |
| POST /membership/me/enrollment, PATCH /membership/me/status | Customer-only self-service; kiểm Identity thực, CAS version, strict body. |
| GET /membership/manage, /membership/manage/:id, /membership/manage/:id/loyalty | membership.manage, MANAGER/ADMIN. |
| GET/POST/PATCH /promotions/manage*, /vouchers/manage* | promotions.manage, MANAGER/ADMIN. |
| GET/POST /services/orders, GET /services/orders/:id | services.order_own, customer/legacy và ADMIN fallback với ownership. |
| GET /services/orders/manage*, POST /services/orders/manage/:id/transitions | services.manage, RECEPTIONIST/MANAGER/ADMIN theo policy transition. |
| GET/POST/PATCH /services/admin* | Service catalog admin giới hạn MANAGER/ADMIN. |
| GET /reports/revenue | reports.read, MANAGER/ADMIN, no-store. |

Platform Admin routes vẫn yêu cầu ADMIN. Không cấp thêm quyền cho MANAGER. [RBAC nguồn](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/ROLE-PERMISSION-MATRIX.md)

`BOOKING_CREATED` và `BOOKING_CANCELLED` dùng outbox hiện có, gồm cancellation do refund-and-cancel. `SERVICE_ORDER_UPDATED`, `MEMBERSHIP_UPGRADED` và event khác giữ deferred. [Notification contract](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/NOTIFICATION-EVENT-CONTRACT.md)

## Windows, PostgreSQL và Docker/cloud

- Node.js 24 + npm. Dùng `npm ci` tại từng service, `npm run check`, `npm test`, `npm run test:run` và `npm run build` ở FE. Các cổng dev 3001/3002/3003. Cấu hình theo template [BE từ repo](../../.env.example) và [FE từ repo](https://github.com/CrissNguyenKhanh/MiroCloudFE/blob/fa2242b878918205e810ec89aca692f61caf825c/.env.example). [Hướng dẫn local](../../docs/local-development.md).
- Chạy PostgreSQL/Chromium trong GitHub-hosted runtime branch. Lab tạo DB riêng trên PostgreSQL 17, ghi manifest synthetic vào RUNNER_TEMP, pin FE SHA/BE tree, chạy full suite và đính kèm evidence. Không đưa manifest hay biến secret vào artifact.
- Docker/Compose dùng runner hosted và DB riêng, ba image độc lập. Kiểm health/ready, DNS service và migration ledger. Hướng dẫn Render/Cloudflare dựa trên [cloud deployment](../../docs/cloud-deployment.md). Khi staging được cấp quyền, lưu baseline, backup/snapshot và ledger trước khi chạy migration, nạp secret qua workspace của nhóm, xác minh health/ready, CORS FE origin, role, outbox, quote/payment và latency từ staging. **CLOUD_VERIFICATION_PENDING**.
- Env staging cần IDs/database URLs riêng, JWT issuer/audience/secret dùng chung theo contract, internal key, Identity/Notification base URLs, FE API URLs ở real mode và allowlist ảnh. Tắt `PAYMENT_MOCK_DEMO_ENABLED`, `SEED_DEMO_ACCOUNTS` và mọi password seed demo trong staging/production. Payment nghiệp vụ vẫn là MOCK do scope.
- Sau khi phối hợp, reviewer pin candidate, đọc migration map và outstanding blockers trước khi mở PR. Test cùng merged result. App rollback dùng image/FE SHA đã ghi nhận; kiểm tương thích schema trước. Nếu một migration đã thay đổi dữ liệu bất tương thích, dùng backup/snapshot đã thử phục hồi và runbook có owner phê duyệt. Không chỉnh ledger để rollback.

## Checklist phối hợp

- **Khánh** xác nhận namespace Revenue và permission wiring, quy ước token version/role change/Notification revocation, Identity staff provisioning ở staging.
- **Thạch** chốt Booking/Media/Review ancestry, ledger 003–015 và backup/rollback, cấp quyền staging PostgreSQL và chạy Render/Pages smoke.
- **Nam** cung cấp contract write check-in/check-out, transaction với Booking row lock, góp ý settlement và lịch sử migration Operations.
- **Hiền** cung cấp ma trận regression, acceptance nội bộ, demo riêng từng booking và theo dõi findings. [Demo](demo.md) · [PR drafts](pr-drafts.md)
