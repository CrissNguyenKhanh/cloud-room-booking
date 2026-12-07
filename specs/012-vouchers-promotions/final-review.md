# Final review · Vouchers & Promotions 012

**Owner** Hiền. **Nghiệm thu nội bộ** PASS. Tích hợp chung chờ Booking, Platform và Operations.

## Checkpoint

| Repo | Baseline 011 | Commit đã chạy | Git tree |
| --- | --- | --- | --- |
| BE | `60dd99aafd80b9c65fe66f823ecc7da1834e1e6d` | `a2c2f70f2d907ae7388731578469bc4cc81efefb` | `5ec6cf85a17cfedd092981a171b29c477ee76335` |
| FE | `6d0b97b02dacbc28fbac9f9e95365d1ba824c38b` | `ebce70d0907b4511a4d1a550a3ca5f042b46723a` | `36b50aa5202c24292b0fe64c69965f0f06c0becf` |
| Lab | `bb76821587cbf5d0139edf56c7dc627ea8878b9e` | `6c60821596629577e68073cace1a23b9c2ef1e83` | `66603a752c0ccfc2dc8849848372e65c26936e88` |

Source dùng `codex/012-vouchers-promotions`. Lab dùng `test/commerce-runtime-verification`, so cây Booking Service với source và checkout FE theo SHA.

## Policy và design

- Chọn một chương trình công khai hoặc một mã voucher chuẩn hóa. Giảm tiền phòng trước booking, theo phần trăm basis points làm tròn xuống hoặc số tiền VND cố định, áp cap/min. Giờ bắt đầu gồm mốc, kết thúc loại mốc. Giá dương sau ưu đãi. Booking đã tạo giữ snapshot và lượt dùng kể cả hủy/hoàn. Policy chính thức PROPOSED.
- Migration tạm 014 tạo promotions/vouchers và thêm khóa tham chiếu/snapshot vào booking. Chính dòng booking là redemption. Booking cũ giữ cột mới null và hash cũ, không backfill. Snapshot giữ original/discount/final, version, điều kiện, hạng lúc đặt và nightly rate gốc. Trigger bảo vệ snapshot.
- Quote đọc nhất quán trong REPEATABLE READ READ ONLY, phát HMAC gắn user/stay/lựa chọn/giá và policy. Booking tính lại bằng BigInt, trả PRICE_CHANGED nếu token không còn khớp. Hash tương thích legacy và chứa voucher chuẩn hóa/promotion/token cho intent mới. Replay xác định trước các kiểm tra market và dùng cùng key/payload khi kết quả HTTP mơ hồ.
- Writer giữ intent advisory lock → Room → Promotion → Voucher → Membership khi cần → booking mới, cùng exclusion constraint. Promotion lock bao phủ quota và per-user count. Mốc hiệu lực kiểm lại sát commit. Payment và refund chỉ dùng lock order kế thừa, Membership giữ trước append EARN/REVERSAL.
- Membership dùng qualifying EARN/REVERSAL và policy 009. Khách ACTIVE có lối sang ưu đãi công khai; điều kiện hạng được tính ở backend, account INACTIVE bị chặn nếu campaign yêu cầu Membership.
- Payment amount = final room amount. Loyalty FLOOR theo actual payment. Refund và adjustment invoice theo số thực thu, reversal đúng EARN. Billing thêm snapshot giá trước/giảm/giá cuối, booked_amount vẫn là giá phòng đã chốt sau ưu đãi, paid_amount là net. Dữ liệu original, discount, gross/refund/net tách nhau cho Revenue sau này.
- Public list ẩn mã riêng. Customer/legacy USER quote own bằng JWT. MANAGER/ADMIN CRUD cho promotion/voucher với optimistic version, metrics, search, pagination và usage. FE hiển thị apply/remove, giá server, điểm dự kiến, stale quote/retry. [Contract](contracts/promotions-http.md) · [Traceability](test-matrix.md)

## Kiểm thử cục bộ

- Windows Node/npm: BE **175 PASS**, 5 PostgreSQL opt-in chạy riêng. Syntax PASS.
- Vitest **217/217** trong 48 tệp, production build PASS. Main chunk CI 522,58 kB còn cảnh báo.

## Runtime

**99 PASS · 0 FAIL · 0 BLOCKED_ENVIRONMENT · 0 NOT_RUN.** 92/92 hồi quy 001–011 và 7/7 Vouchers & Promotions qua PostgreSQL 17, ba service thật và Chromium production 360/1280.

| Case | Kết quả | Kiểm chứng |
| --- | --- | --- |
| 012/TC-01 | PASS | Fixed/bps, cap/min/zero, cửa sổ thời gian, private, tamper và stale quote. |
| 012/TC-02 | PASS | Hash legacy, expiry/replay, quota cạnh tranh/per-user, overlap rollback. |
| 012/TC-03 | PASS | Chờ khóa promotion/voucher/membership, tier ACTIVE/INACTIVE và immutable snapshot. |
| 012/TC-04 | PASS | Payment/Billing/Loyalty/Refund/Invoices theo final, RBAC và usage. |
| 012/TC-05 | PASS | Admin/Customer Chromium production, 360/1280, mất phản hồi, apply/remove, eligibility, payment/refund/invoice và disable. |
| 012/TC-06 | PASS | Booking 001–014 clean, upgrade 013→014 giữ dữ liệu và hash cũ, rerun. |
| 012/TC-07 | PASS | 92 runtime case trước, full suites, syntax và production build. |

Run `47770577467`, job `146465813967`. Artifact gọn `16037999113` gồm matrix và sáu ảnh fixture, SHA-256 `4a577c9a206dd9765d6a51335b6f3e6d356bd8cb81d566f8b92127f5164d254c`, hết hạn 14:19 ngày 06/01/2027 (UTC+7). Artifact đầy đủ `16038128568` có SHA-256 `bdf3cdb4b03fa7d77c8148c5fea32ab1d6df0033cada0580a597fc309ba5e357`. Đã lưu cục bộ matrix, tóm tắt, ảnh và checksum theo allowlist. [Workflow](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47770577467) · [Artifact gọn](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47770577467/artifacts/16037999113) · [Artifact đầy đủ](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47770577467/artifacts/16038128568)

## Findings và phụ thuộc

- Lượt đầu phát hiện CHECK 014 coi hạng null và requires_membership=false là false; đã thêm nhánh null rõ ràng. Browser đã dùng locator theo role cho hạng tối thiểu. [Run đầu](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47769068621)
- Lượt hai qua các case 012; H02/TC-32 bị đẩy khỏi trang đầu My Bookings khi fixture 012 dùng chung tài khoản. Đã tách khách synthetic của PostgreSQL 012 và giữ nguyên ca H02. [Run thứ hai](https://github.com/CrissNguyenKhanh/cloud-room-booking/actions/runs/47769852045)
- Checkout chỉ hiển thị giá authoritative sau khi có quote. Kiểm browser gồm ảnh trước/sau, replay sau mất phản hồi và giữ snapshot qua refund/disable.
- Browser dùng Customer và ADMIN, MANAGER được kiểm HTTP JWT lab. Policy chung, migration 006–014, provisioning MANAGER, checkout/settlement và Docker/cloud verification cần phối hợp. Milestone 013 Revenue Statistics giữ PROPOSED. [Roadmap](../../docs/commerce-membership-roadmap.md)
