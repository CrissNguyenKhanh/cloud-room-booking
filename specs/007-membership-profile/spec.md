# Đặc tả 007 · Membership Profile

**Owner** Hiền · **Ngày** 06/12/2026 · **Nhánh** `codex/007-membership-profile` · **Phạm vi** phát triển nội bộ.

## User scenarios & testing

- **US1 · Xem và chủ động tham gia (P1).** Khách mở mục Thành viên từ tài khoản, thấy lời mời nếu chưa tham gia. Sau xác nhận, thấy mã, ngày tham gia và trạng thái. Kiểm độc lập với tài khoản mới và nhiều request lặp.
- **US2 · Tự quản lý tham gia (P1).** Khách tạm dừng hoặc kích hoạt lại sau khi xác nhận, giữ nguyên mã/ngày. Nếu bản xem cũ, tải lại trạng thái trước lần sửa tiếp theo.
- **US3 · Quản lý tra cứu (P2).** Manager/Admin xem danh sách, tìm chính xác hoặc theo tiền tố mã, lọc ACTIVE/INACTIVE, phân trang và mở chi tiết. Tổng danh sách thuộc filter hiện tại.

## Clarifications

- MP-D01 · `INTERNAL_DEVELOPMENT` opt-in bằng POST riêng, có xác nhận. Chưa có quy định tự enroll hoặc chính sách duyệt hồ sơ. Không sửa đăng ký Identity.
- MP-D02 · `INTERNAL_DEVELOPMENT` ACTIVE/INACTIVE tự quản qua PATCH version. POST chỉ đảm bảo tồn tại hồ sơ, giữ INACTIVE nếu đã tạm dừng. Không cấp mã khác khi kích hoạt lại.
- MP-D03 · `INTERNAL_DEVELOPMENT` ghi own là action cục bộ chỉ CUSTOMER và legacy USER, có kiểm tra role/status sống qua Identity HTTP. Không tái dùng quyền đọc như quyền ghi chung. Đưa quyền ghi chính thức và chính sách đồng ý ra nhóm khi tích hợp.
- MP-D04 · `INTERNAL_DEVELOPMENT` MANAGER/ADMIN đọc staff list/detail theo `membership.manage`, staff UI đặt ngoài platform-admin. Không có nghiệp vụ staff sửa trạng thái và không cấp membership cho staff.
- MP-D05 · `TEMPORARY_MIGRATION_VERSION` 010 chỉ dùng nhánh độc lập và lab. Giữ số 006–009 tạm. Không đại diện phê duyệt của nhóm.

## Functional requirements

| FR | Yêu cầu |
| --- | --- |
| FR-01 | GET own trả hồ sơ hoặc data null, không tạo hồ sơ. Ownership lấy từ JWT. |
| FR-02 | CUSTOMER/legacy USER chủ động tham gia, một hồ sơ và mã duy nhất qua retry/concurrency. |
| FR-03 | CUSTOMER/legacy USER có thể tạm dừng/kích hoạt lại qua expected_version; giữ mã và ngày tham gia. |
| FR-04 | MANAGER/ADMIN tra cứu danh sách, filter/search/page và chi tiết theo role, ngoài đường dẫn platform-admin. |
| FR-05 | Dữ liệu tối thiểu, tách Identity. Fail closed khi JWT, role, input hoặc live Identity check không hợp lệ. |
| FR-06 | GUI own và staff dùng design system, có states, retry, confirmation và responsive. |
| FR-07 | Migration Booking có version, giữ business và runtime 001–006 hoạt động. |

## Acceptance criteria

| AC | Điều kiện đạt |
| --- | --- |
| AC-01 | Customer chưa tham gia đọc null 200 nhiều lần; sau enrollment chỉ đọc hồ sơ mình trong cả ACTIVE/INACTIVE. |
| AC-02 | POST lần đầu 201; retry và đồng thời cùng user chỉ một row/code và các POST sau trả 200 cùng hồ sơ. User khác có code riêng. |
| AC-03 | Body enrollment và status phải strict. Không nhận user ID, role, mã, points hoặc trường ngoài contract. |
| AC-04 | Tạm dừng và kích hoạt lại tăng version đúng một lần, giữ code/joined_at. PATCH stale trả 409 và không ghi. |
| AC-05 | Guest/invalid/expired JWT hoặc subject sai bị 401. Unauthorized role 403. Legacy USER tương đương CUSTOMER. ADMIN fallback chỉ đọc own và staff, không enroll. |
| AC-06 | Mutation kiểm subject và role/status thật từ Identity. Tài khoản không hợp lệ hoặc dependency lỗi bị chặn trước khi ghi. |
| AC-07 | Staff list/detail chỉ MANAGER/ADMIN. Search tiền tố mã, filter enum và pagination ổn định, missing detail 404. |
| AC-08 | Projection chỉ id, code, trạng thái, ngày, version. No-store và request ID/error envelope chuẩn. Không dùng dữ liệu profile Identity để tìm kiếm. |
| AC-09 | Own UI có trạng thái chưa tham gia, loading/error/retry, trình xác nhận và thẻ thành viên. 360/1280 px không tràn. |
| AC-10 | Staff UI có list/filter/detail và empty/error/retry. Role không có quyền không mở được view. |
| AC-11 | PostgreSQL enforce unique/check, migration clean/upgrade/rerun. GET không ghi, an toàn khi thực thi đồng thời. |
| AC-12 | Hồi quy 52 case runtime 001–006, toàn bộ BE, FE và build. Không thêm điểm, tier/benefit, invoice, refund, voucher, promotion, revenue, event hay checkout. |

## Key entities và success criteria

Một Membership thuộc một Identity UUID và do Booking sở hữu. Mã ổn định theo UUID thành viên. Giá trị ACTIVE/INACTIVE ghi nhận tùy chọn tham gia. Version phục vụ optimistic concurrency. Hoàn thành khi toàn bộ AC có bằng chứng HTTP hoặc runtime tương ứng và regression 001–006 qua. [Audit](baseline-audit.md) · [Plan](plan.md)
