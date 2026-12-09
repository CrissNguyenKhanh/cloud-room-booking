# Gate 3 — Nghiệm thu nội bộ Revenue Statistics

**Kết luận** Milestone 013 đạt nghiệm thu nội bộ trên lab cô lập. Scope có 9 FR, 18 AC, 9 task và 8 runtime case. Spec Kit 1.4.4 xác nhận thư mục feature và tài liệu điều kiện tiên quyết. [Truy vết](test-matrix.md) · [Quyết định](change-record.md).

## Baseline và checkpoint

| Thành phần | Baseline 012 | Commit đã chạy | Commit tree |
| --- | --- | --- | --- |
| Booking backend | `54eda71db94b2a10f8cc5a87eda839e08470503d` | `68d7cb5aa2f08b6635cfbf837f2705c4bef6848a` | `6a1cffe52c8f81d1c467651e1c3ad4d6be3d0e3e` |
| Frontend | `ebce70d0907b4511a4d1a550a3ca5f042b46723a` | `fa2242b878918205e810ec89aca692f61caf825c` | `668e77d16151ac4ba92c5924e4553b10f2833b23` |
| Commerce runtime | `6c60821596629577e68073cace1a23b9c2ef1e83` | `10130cf08d794187b068ec3d797e5cf59c9179dd` | `f135bd8c0661dfddffcfbe7b26126f25908cf365` |

BE và FE dùng `codex/013-revenue-statistics`. Lab dùng `test/commerce-runtime-verification`, với Booking subtree `a2b8360cd4c08998e986fb15176cbf48f7fabda3` khớp commit source backend. Tài liệu nghiệm thu được bổ sung vào nhánh backend sau khi lab chạy.

## Kiểm chứng cục bộ

Windows Node 24.14.1 và npm 11.11.0. Backend syntax PASS và 179 test PASS (9 Identity, 120 Booking, 50 Notification; 5 harness opt-in giữ cấu hình mặc định local). Frontend Vitest 224/224 và build real mode PASS. Route Revenue tải lazy, khoảng 11,79 kB JS. Vite vẫn báo main chunk 524,27 kB, tăng khoảng 1,69 kB so với checkpoint 012.

## PostgreSQL 17

- `013/TC-01–04` PASS. Các SELECT đối chứng riêng cho Payment, Refund, Booking và phí dịch vụ xác nhận số liệu. Payment giảm giá 800.000 ₫, tổng kỳ 1.100.000 ₫ thu, 1.500.000 ₫ hoàn và −400.000 ₫ thực thu. Hai invoice gốc và hai adjustment tồn tại trong fixture; phí dịch vụ hoàn thành 120.000 ₫ được ghi riêng.
- Kiểm biên UTC+7, ngày/tháng cắt kỳ, payment/refund khác kỳ, thời gian không có dòng tiền, tổng 9.007.199.254.740.995 ₫, snapshot đọc trong khi kết nối khác ghi và fingerprint trước/sau.
- `EXPLAIN ANALYZE` với 25.000 booking, 25.000 payment, 5.000 refund, 10.000 đơn dịch vụ trên cửa sổ 90 ngày. Execution 44.619 ms, planning 0.921 ms. Giữ migrations 001–014 và dùng read model một SELECT.
- MANAGER và ADMIN pass HTTP với JWT ký trong lab. Các role khác và guest bị chặn theo RBAC contract. Kiểm envelope, `X-Request-Id`, no-store và payload aggregate.

## Chromium real mode

- `013/TC-05–07` PASS với production bundle, ba service và PostgreSQL thật. ADMIN đăng nhập qua Identity, mở Revenue từ menu Commerce, đổi kỳ và granularity, đối chiếu biểu đồ và bảng.
- Đổi tên bảng tạm trong DB lab tạo lỗi PostgreSQL thật; retry cùng bộ lọc hiển thị dữ liệu sau khi phục hồi. Kiểm CSV UTF-8 BOM, dữ liệu âm và VND lớn, cùng hành vi cuộn bảng ở viewport 360/1280 px. Vitest kiểm formula injection.
- Đối chiếu concept và ảnh production trên 5 nhóm gồm màu navy/copper, Noto Serif, bố cục preset và filter, thứ bậc số liệu và biểu đồ, cùng bảng đối chiếu responsive. Giữ header/footer CloudStay. Giá booking xếp theo hàng trên màn hình 360 px, có chỉ dẫn cuộn khi bảng vượt chiều rộng. Ngày công bố trên dòng kỳ báo cáo dùng dd/MM/yyyy.

## Hồi quy và evidence

- 99/99 runtime case của 001–012 và 8/8 của 013. Tổng 107 PASS, 0 FAIL, 0 NOT_RUN và 0 BLOCKED_ENVIRONMENT. Run giữ migration 001–014 trên DB sạch và lộ trình nâng cấp của các milestone trước.
- [Workflow 47778716113](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47778716113) · [Job 146492577893](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47778716113/job/146492577893) · [Artifact 16041213159, lưu 30 ngày](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47778716113/artifacts/16041213159).
- SHA-256 ZIP đã đối chiếu `7fc915e90bd4407d9ec5aebc3fc4635d0905e438569604c013098269b4718d95`. Artifact có ma trận, kết quả EXPLAIN và ảnh dashboard desktop/mobile, filter, đối chiếu. Báo cáo runtime gắn ba SHA và chỉ dùng fixture synthetic.

## Finding và remediation

- Kiểm tra dữ liệu chuyển đổi `.00` về chuỗi số nguyên canonical trước khi tính BigInt.
- Run 47775781924 phát hiện fixture ưu đãi hết hiệu lực ở thời điểm PostgreSQL kiểm tra commit và bước đăng nhập ADMIN dẫn tới trang Platform. Điều chỉnh thời hạn fixture theo giờ lab, tắt ưu đãi synthetic sau seed và mở đúng menu Commerce.
- Run 47776481851 phát hiện Identity adapter chuẩn hóa role thành chữ thường. Revenue dùng chuẩn hóa role cục bộ trước khi kiểm quyền. Vitest dùng `admin` và `manager` đúng shape của adapter; Chromium kiểm tra bằng Identity thật.
- Review ảnh 360 px dẫn tới xếp các giá trị booking theo hàng và bổ sung chỉ dẫn cuộn bảng. Run 47778345221 phát hiện selector vùng cuộn trùng tên với section ngoài; harness dùng đúng container cuộn. Runtime cuối kiểm lại kết quả tài chính, bộ lọc, CSV và toàn bộ hồi quy. Ảnh mobile ghi lại trạng thái focus của liên kết bỏ qua điều hướng hiện có. Input ngày dùng cách hiển thị native của trình duyệt; dòng kỳ báo cáo cố định dd/MM/yyyy.

## Tích hợp

Namespace `/api/v1/reports/revenue` là quyết định triển khai nội bộ theo Commerce handoff. Đồng bộ module boundaries, nối shared `reports.read` và provisioning MANAGER vẫn cần phối hợp với Platform. Bằng chứng MANAGER ở lớp HTTP; Chromium ở lớp ADMIN. Checkout/settlement dịch vụ, điều phối các migration tạm và cloud verification còn mở trong roadmap. Milestone 014 giữ `PROPOSED`.
