# Kế hoạch triển khai — H12 Service Catalog

**Ngày** 06/12/2026 · **Trạng thái** `DRAFT` · **Gate 2** `NOT READY`

## Tóm tắt

Một bảng catalog trong Booking Service, một `GET /api/v1/services` công khai theo đề xuất và một trang CloudStay `/services`. API trả projection dữ liệu đã duyệt, FE chỉ đọc và giữ design system hiện có. Kiểm chứng trên Windows bằng Node/npm và PostgreSQL test được cấp cho integration. [Đặc tả 8 FR, 13 AC](spec.md) · [Gate 1 decisions](gate-1-decisions.md)

## Technical context

| Mục | Dự thảo |
| --- | --- |
| Baseline | Duy trì đề xuất BE `c2a1e93` + FE `e2bcef0` cho H02/H12. `ad547e6` là nhánh Platform/RBAC cần quyết định tích hợp riêng. [Research](research.md) |
| Hệ thống | Booking Service/Express/`pg` dùng schema `booking`, FE React/Vite. Node/npm trên Windows, PostgreSQL test thật do nhóm cấp, Docker/cloud phối hợp Thạch. |
| Storage và phạm vi | `booking.hotel_services`, giá nguyên VND. Một versioned migration do Booking sở hữu sau khi phối hợp số với Nam/Thạch. Chỉ danh mục read-only Phase 1. |
| Hạ tầng test | Node test/Supertest, Vitest và Vite build, PostgreSQL thật cho migration và dữ liệu, browser real mode qua HTTP. Docker/Render/Pages kiểm riêng với Thạch. |
| Approval | H12-D01–D03 còn `PROPOSED`. Đích test và quyền ghi cần xác nhận trước khi thực thi các bước liên quan tới DB. |

## Constitution Check

| Nguyên tắc | Áp dụng |
| --- | --- |
| I–II · Spec và contract | Giữ 8 FR, 13 AC. Thêm một route mới dưới `/api/v1`, dùng envelope và request ID hiện có. Giữ API của H02. |
| III–IV · Ownership và schema | Commerce/Booking sở hữu table, app wiring và migration. Dùng schema hiện tại, không FK ngoài schema. Số migration chọn sau khi kiểm refs và ledger. |
| V–VII · Test và bảo mật | Test contract/projection, fallback và constraints. Public chỉ đọc dữ liệu được phép công bố. Fixture runner fail closed, chỉ ghi vào DB test đã cấp. E2E đọc kết quả thật qua backend HTTP. |
| VIII–X · Phạm vi, Git và evidence | Không thêm service, dependency, event hoặc admin API. Nhánh/PR sau approval, tài liệu giữ baseline `PROPOSED`. Bằng chứng DB/browser tách khỏi unit/fake. |

## Technical design

### Backend và dữ liệu

- Dùng `services/booking-service/src/modules/commerce/` cho catalog. Giữ pattern repository truy vấn, service trả dữ liệu theo contract, controller mỏng và router/app wiring hiện có. Repository lấy đúng bảy trường công khai. Query không theo input động, sắp xếp `name ASC, id ASC`. List rỗng là thành công.
- Bảng `booking.hotel_services` có UUID, name, description, image URL nullable, price integer không âm, VND và status `AVAILABLE`/`UNAVAILABLE`. Ánh xạ cột `price` → `price_amount`, `status` → `availability_status` ở projection/DTO để giữ wire contract Gate 1. Dùng Zod hiện có cho fixture và kiểm hợp đồng biên. Xem [data model](data-model.md).
- Chọn số migration SQL mới sau khi duyệt, kiểm mọi nhánh Booking song song và ledger đích. Kiểm DB sạch với toàn bộ chain và DB upgrade đã ở Booking 001–005 của baseline đã duyệt. Fixture test dùng UUID ổn định và upsert có phạm vi trong transaction, người vận hành xác minh đích và quyền trước khi ghi.
- Đặt route public theo pattern `/rooms`, không gắn auth/permission đối với GET H12 nếu H12-D02 được duyệt. Tiếp tục error handler và request ID. Lỗi truy vấn chuyển thành `500 INTERNAL_ERROR` ở boundary H12, dữ liệu driver giữ trong log backend. Không thêm write methods/route detail, bảng orders/billing hoặc notification event. [Contract triển khai](contracts/service-catalog-http.md)

### Frontend

- Gắn một adapter qua Booking HTTP client trong `src/api/http/`, tái sử dụng `preserveEnvelope` và pattern mapping để nhận diện JSON sai. Giữ `price_amount: 0` thành giá hợp lệ, validate number/currency/status trước `formatCurrency`. Trạng thái lạ hoặc thiếu trường nghiệp vụ thành error state. Ảnh thiếu, sai policy hoặc hỏng chuyển sang placeholder mà vẫn giữ thông tin thẻ.
- Thêm route `/services`, mục **Dịch vụ** và thẻ responsive theo layout/navigation/card grid CloudStay. Giữ `LoadingState`, `EmptyState`, `ErrorState` và retry hiện có. Bỏ phản hồi đến muộn khi unmount hoặc lượt tải đã thay. Nhãn chữ phân biệt khả dụng. Browser tải URL ảnh từ item, không qua room media. Mock/offline dùng trạng thái chưa tải được, tránh danh mục hardcode.

### Kiểm chứng và thứ tự

Thực hiện theo [tasks A–F](tasks.md). Unit/HTTP dùng fake chạy trên Windows sau approval và không phụ thuộc DB test. Dùng các đường clean/upgrade riêng trên PostgreSQL test, so sánh ledger và dữ liệu cũ. Browser real mode xác nhận H12 với hai trạng thái, giá 0, lỗi/retry và fallback. Thạch hỗ trợ Docker build/cloud preview theo phân công. [Quickstart](quickstart.md) · [Test matrix](test-matrix.md)

## Điều kiện chốt Gate 2

Khánh và owner ghi bằng chứng duyệt H12-D01–D03, chốt số migration trước khi tạo SQL và Technical Reviewer duyệt checklist. PostgreSQL test/browser và deployment chỉ nhận kết quả nghiệm thu khi có bằng chứng thật. Hồ sơ này độc lập với phê duyệt H02. [Gate 2 review](gate-2-review.md)
