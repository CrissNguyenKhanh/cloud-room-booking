# Test matrix — H12 Service Catalog

**Trạng thái** Đã chạy kiểm thử cục bộ · **PostgreSQL và browser real mode** theo [backlog tích lũy](../005-service-administration/runtime-backlog.md).

`BE`/`FE` gồm unit, fake HTTP và component/adapter. `PG` yêu cầu PostgreSQL test thật đã cấp. `Browser` yêu cầu frontend real mode qua HTTP và DB test. Các test Payment/RBAC đã chạy trong [research](research.md) là bằng chứng baseline riêng.

## Bằng chứng kiểm thử

TC-10, TC-15–TC-20 và TC-22 dùng lab cô lập. Phiên bản tiêu chí CTA và lịch sử TC-19 nằm trong [change record](changes/catalog-ordering-integration.md).

Booking `tests/service-catalog.test.js`, `tests/service-catalog-fixture.test.js`; FE `serviceCatalog.test.js`, `ServiceCatalogCard.test.jsx`, `ServiceCatalogPage.test.jsx`. Kết quả chạy suite được ghi tại [Gate 2 review](gate-2-review.md).

Gate 3 đã chạy TC-09 lớp UI bằng Edge Headless với HTTP giả lập tại loopback. Qua 360 px và 1280 px, Tab vào retry có focus nhìn thấy, Space gửi lại GET, hai thẻ không tràn ngang. Bằng chứng browser real mode tiếp tục thuộc TC-19–TC-20. Các suite cục bộ, build và test opt-in bỏ qua ghi ở [Phase 1 integration review](../phase1/integration-review.md). [Final review](final-review.md)

| Case | Lớp | AC | Thao tác | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| TC-01 | BE, FE | AC-01, AC-10 | Mở link/direct route và gọi GET catalog ở trạng thái guest. Thử lại với Bearer của customer. | Public read không phụ thuộc JWT, không chuyển login. Các route auth của Booking vẫn giữ guard riêng. |
| TC-02 | BE, FE | AC-02, AC-10, AC-12 | List hai item có các trường hợp lệ, fixture nội bộ có thêm field ngoài projection. | JSON chỉ có 7 trường, mapping đúng, ảnh lấy từ item và không gọi catalog theo thẻ. |
| TC-03 | FE | AC-03, AC-13 | Định dạng `0`, giá dương và cận trên int32, rồi thử giá sai kiểu/miền từ response. | Hiển thị giá VND hợp lệ. Invalid không được đổi thành `0`. |
| TC-04 | BE, FE | AC-04 | Trả và render item `AVAILABLE` cùng `UNAVAILABLE`. | Cả hai có nhãn chữ. H12 standalone không có CTA đặt; tích hợp 003 chỉ có liên kết đặt ở AVAILABLE. Cả hai phạm vi không có CTA thanh toán. |
| TC-05 | FE | AC-05 | Giữ promise GET rồi giải quyết thành công. | Hiện loading đến khi có response, sau đó hiện list. |
| TC-06 | BE, FE | AC-06 | Cấu hình nguồn dữ liệu rỗng. | HTTP `200 {data:[]}` và empty state, số thẻ bằng 0. |
| TC-07 | BE, FE | AC-07 | Giả lỗi DB sau routing, rồi thử network/timeout và bấm retry. | `500 INTERNAL_ERROR`, shared envelope và request ID có thể đối chiếu. Retry gửi GET mới và hiện dữ liệu khi thành công. |
| TC-08 | FE | AC-08, AC-11 | URL null, URL không được phép và HTTPS hỏng tải. | Placeholder giữ khung ảnh và metadata; không tải URL sai policy. |
| TC-09 | FE, Browser | AC-09 | Kiểm 360 px/1280 px và tab bằng bàn phím. | Không tràn ngang, giá/mô tả đọc được, focus vào link và retry rõ. |
| TC-10 | BE, PG | AC-10 | Kiểm route chỉ có GET và dùng các method ghi với fixture hợp lệ runner test. | Write methods không được dispatch tới catalog, test DB/ repository không có mutation. |
| TC-11 | FE | AC-11 | Render name/description có ký tự markup và ảnh thuộc nguồn hợp lệ. | Chuỗi hiển thị như text và ảnh trong layout. Không đưa field nội bộ vào thẻ. |
| TC-12 | FE | AC-07, AC-12 | Rời/mở trang hoặc retry khi response cũ đến sau. | Kết quả cũ bị bỏ qua, danh mục dùng lượt tải mới. |
| TC-13 | FE | AC-03, AC-06, AC-13 | GET trả envelope sai, `data` không là array, thiếu trường nghiệp vụ hoặc giá/currency/status sai. | Error state với retry. Không hiển thị empty, 0 hay AVAILABLE giả. |
| TC-14 | FE | AC-06, AC-13 | Vào `/services` trong mock/offline chưa có catalog thật. | Thông báo trạng thái không tải được. Không có danh mục cứng, request Render ngầm hoặc fallback giữa backend khác. |
| TC-15 | BE, PG | AC-02, AC-03, AC-04, AC-11, AC-13 | Kiểm constraint giá âm/vượt miền, currency/status sai, name/description rỗng, null ảnh. Kiểm validator fixture với giá phân số/chuỗi và host sai. | DB từ chối vi phạm constraint. Validator từ chối dữ liệu sai trước query; giá 0 và null ảnh được chấp nhận. |
| TC-16 | PG | AC-02, AC-06, AC-10 | DB sạch, chạy chain baseline đã duyệt và migration H12; gọi GET trước seed. | Ledger đúng, bảng/constraints tồn tại, `{data:[]}` và GET không ghi dữ liệu. |
| TC-17 | PG | AC-02, AC-12 | Upgrade DB Booking 001–005 sau khi ghi mẫu room/booking/payment. Rerun migration. | Chỉ áp dụng migration H12 đã phối hợp, fixture cũ giữ nguyên và rerun skip. |
| TC-18 | BE, PG | AC-02, AC-03, AC-04, AC-08, AC-12 | Chạy fixture runner hai lần trên DB test đã cấp, có row không thuộc fixtures. Kiểm guard sai đích bằng config/mock. | Cùng ID và count cho fixture sau lần hai. Row khác giữ nguyên. Đích sai bị từ chối trước mutation. |
| TC-19 | Browser, PG | AC-01, AC-02, AC-03, AC-04, AC-10, AC-12 | Guest mở `/services` ở real mode, xem giá 0/dương, hai trạng thái, ảnh hợp lệ và reload sau khi fixture được cập nhật. Đối chiếu row trước/sau khi xem và mở CTA. | GET công khai trả dữ liệu thật và không ghi. Tải catalog không yêu cầu login, không tạo đơn/payment. Bản tích hợp 003 chỉ có CTA đặt ở AVAILABLE, dẫn đúng route bảo vệ phiên. UNAVAILABLE không có CTA. Không có CTA thanh toán. Reload thấy fixture mới. Standalone giữ tiêu chí không CTA đặt theo TC-04. |
| TC-20 | Browser, PG | AC-05, AC-07, AC-08, AC-09, AC-11 | Trong lab, trì hoãn GET, gây lỗi tạm thời, retry, thử ảnh hỏng/null và hai viewport. | Loading, error và retry phân biệt. Ảnh fallback vẫn giữ thẻ đọc được và điều hướng/focus hợp lệ. |
| TC-21 | BE, FE | AC-01, AC-07, AC-10 | Chạy regression BE/FE, kiểm route/payment cũ và FE build. Nếu nhóm chọn `ad547e6`, kiểm auth migration và smoke FE tương ứng theo scope được duyệt. | Syntax/test/build có kết quả theo SHA. H12 không đổi H02, auth, rooms/media/reviews hoặc outbox. |
| TC-22 | BE, PG | AC-02, AC-12 | Hai item trùng tên khác UUID, thêm một item tạm ngưng. Đọc lại hai lần. | DB trả thứ tự `name ASC, id ASC`, đủ hai status, không phụ thuộc thời điểm insert. |

[Quy trình chạy](quickstart.md) · [Traceability](traceability-matrix.md). Docker build và deployment evidence do Thạch thu riêng.
