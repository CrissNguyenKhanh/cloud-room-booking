# CloudStay — Runbook phát hành Thạch

Tài liệu chuẩn bị, không phải biên bản production đã phát hành. Phiên tích hợp này dừng ở main local; không push, deploy hoặc kết nối Neon production.

## Mốc và điều kiện phát hành

Nguồn, integration và local release merge SHAs nằm trong [THACH-INTEGRATION-FINAL-REPORT.md](THACH-INTEGRATION-FINAL-REPORT.md); HEAD gồm tài liệu được chốt trong `D:/rms/cloudstay-thach-work/final-git-state.json`. Baseline rollback BE `7c10f362391971e1688595c912218b0c12746f7b`, FE `e016ca5aead0748849f11241b1202f31dc0d0d5f`.

Thạch là code-only trên schema 017. Không thêm migration và không sửa 001–017. Không tự chạy lại 009–017 chỉ vì phát hành Thạch. Production ledger và cấu hình cloud chưa được đọc; operator cần xác minh ở phiên phát hành được cho phép.

## Backup Neon mới — do operator thực hiện khi được phép

1. Chọn đúng project/production branch CloudStay; đối chiếu database `neondb`, port 5432, owner `neondb_owner`. Ghi project ID, branch ID, thời điểm UTC, endpoint và SHA/image đang live vào biên bản riêng không chứa secret.
2. Host pooled được Leader cung cấp: `ep-dawn-bonus-b4jhs6ox-pooler.c-6.us-east-2.aws.neon.tech`. Host direct `ep-dawn-bonus-b4jhs6ox.c-6.us-east-2.aws.neon.tech` phải được đối chiếu Console trước khi dùng. Chỉ hai hostname khớp tuyệt đối; tuyệt đối loại endpoint prefix `ep-blue-lake-azqlt1vk` và cụm miro-*.
3. Tạo child branch mới từ đúng production parent tại điểm hiện tại, ví dụ `backup-cloudstay-before-thach-YYYYMMDD-HHMMUTC`. Kiểm tra parent/time/branch ID và trạng thái sẵn sàng; không coi một backup cũ là backup của lần phát hành này. Neon hỗ trợ child branch copy-on-write độc lập dữ liệu với parent. [Neon: Manage branches](https://neon.com/docs/manage/branches).
4. Trên bản sao được phép, xác minh đọc được ledger/bảng/số liệu nền và thử quy trình restore/đổi endpoint. Lưu tham chiếu backup và kế hoạch phục hồi; không tự reset/restore production.
5. Nếu cần schema apply do backlog Hiền, tạo checkpoint backup sau khi write đã được đóng và transaction đã drain. Không apply khi chưa xác minh backup và maintenance.

## Maintenance window

- Ghi giờ bắt đầu/kết thúc dự kiến, người điều phối, người kiểm tra BE/FE, backup ID và điểm rollback.
- Chặn write từ cả FE và mọi đường API trực tiếp: booking/payment, reschedule/cancel, Operations, service order, promotion/membership, refund/invoice và tác vụ ghi liên quan. Giữ health/ready và lối operator smoke nếu cơ chế ingress hiện có hỗ trợ.
- Tắt nút checkout trên FE riêng lẻ không đủ để ngăn direct API. Repo không cung cấp một cờ maintenance toàn hệ thống đã được QA; không tự đặt biến `MAINTENANCE_MODE` rồi giả định có hiệu lực. Operator phải chứng minh ingress/runtime gate đang chặn mọi origin write trước khi schema apply. Nếu chưa có gate đó, chưa đủ điều kiện apply.
- Đợi request/transaction đang chạy kết thúc, ghi baseline ledger/counts, kiểm không còn worker/cron khác ghi vào Booking. Không dừng/chỉnh miro-* hoặc RMS-AI.

## Xác minh schema và owner (chỉ ở phiên production đã được cho phép)

Ledger phải có đúng tên 001–017 được liệt kê trong báo cáo; giữ nguyên legacy ledger được runner hỗ trợ. Kiểm `pg_tables.tableowner`, ACL/sequence/function và runtime role thực tế. Không giả định tất cả bảng thuộc neondb_owner, không đổi owner hàng loạt để ép migration qua.

Thạch đã được kiểm trên local mixed owner và runtime không DDL. Điều đó không chứng minh role/ACL production giống QA. Nếu role production có quyền elevated legacy, dừng để xử lý theo quyết định vận hành riêng; không tự bật ngoại lệ `ALLOW_EXISTING_NEON_RUNTIME_ROLE`.

### PowerShell dry-run / apply có điều kiện

Khối sau chỉ là hướng dẫn cho operator, **chưa chạy trên production**. URL nhập kín, không dán vào chat hoặc lưu vào Git.

```powershell
Set-Location -LiteralPath 'D:\aecloud\cloud-room-booking'
if (-not (Test-Path -LiteralPath '.\scripts\migrate-neon-commerce.mjs')) {
    throw 'Missing checked-in migration runner'
}
$cloudstayOwnerSecret = Read-Host 'CloudStay owner URL from secret store' -AsSecureString
$cloudstaySecretPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($cloudstayOwnerSecret)
try {
    $env:CLOUDSTAY_OWNER_DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($cloudstaySecretPtr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($cloudstaySecretPtr)
}
node .\scripts\migrate-neon-commerce.mjs --dry-run
if ($LASTEXITCODE -ne 0) { throw 'Dry-run failed; keep write gate closed' }
```

Nếu ledger đã ở 017, dry-run cần `pending: []`; **bỏ qua apply và chuyển deploy code**. Nếu còn thiếu 009–017, đó là backlog phát hành Hiền, không phải migration mới Thạch: so pending với đúng filenames, xử lý owner/ACL và hoàn tất phê duyệt phát hành/backup/maintenance riêng trước khi dùng đoạn dưới.

```powershell
# CHỈ cho backlog 009–017 đã được duyệt; KHÔNG chạy cho Thạch khi pending rỗng.
$env:CONFIRM_CLOUDSTAY_DB_HOST = 'ep-dawn-bonus-b4jhs6ox-pooler.c-6.us-east-2.aws.neon.tech'
node .\scripts\migrate-neon-commerce.mjs --apply
if ($LASTEXITCODE -ne 0) { throw 'Apply failed; keep write gate closed and inspect ledger' }
node .\scripts\migrate-neon-commerce.mjs --dry-run
if ($LASTEXITCODE -ne 0) { throw 'Post-apply verification failed' }
Remove-Item Env:CLOUDSTAY_OWNER_DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:CONFIRM_CLOUDSTAY_DB_HOST -ErrorAction SilentlyContinue
```

Runner dùng transaction cho DDL/ledger/grants/verification, advisory lock và kiểm baseline counts. Apply thất bại trước COMMIT thì rollback; không xóa ledger hoặc sửa file migration cũ để chạy lại. Với Thạch không có schema apply bắt buộc.

## Đẩy Backend và theo dõi Render — lần phát hành tương lai

1. Đối chiếu `git remote -v`, branch origin/main, release SHA và linked repository/branch của đúng các service CloudStay. Không dùng service miro-* dù cùng tài khoản. Xác minh rollback deployment hiện live được lưu.
2. Fetch lại trước push; nếu origin/main đã thay đổi thì tích hợp lại và kiểm vùng bị ảnh hưởng. Không force push hoặc ghi đè main người khác. Khi phiên phát hành được cho phép, push BE main một lần.
3. Theo dõi Deploys/Events trên đúng CloudStay Render service: commit SHA, build/image, startup logs, health/ready; không coi một deploy cũ đang Live là deploy mới. Render tự deploy theo linked branch và chế độ On Commit/After CI Checks Pass; xác minh chế độ đang dùng thay vì giả định. [Render: Deploys](https://render.com/docs/deploys).
4. Booking container runtime chạy server bằng runtime role, không tự migrate bằng owner. Không thay JWT/internal keys hoặc URL ngoài phạm vi rollout. Identity/Notification chỉ redeploy nếu cấu hình hiện có yêu cầu; xác nhận cả ba vẫn healthy.
5. BE cloud smoke: health/ready; rooms/search/amenities/similar/calendar; login/session; quote/booking/reschedule/payment; Operations/service/invoice/refund; RBAC và BOOKING_DISCOUNT_LOCKED. Dùng fixture cloud riêng đã được cho phép, giữ traffic gate đóng. BE chưa đạt thì không push FE.

## Frontend và Cloudflare

1. Chọn đúng CloudStay Pages project kết nối repository Frontend này. Xác minh project/production hostname/branch trực tiếp; không dùng `mirocloudfe.pages.dev`. Repo tên MiroCloudFE không có nghĩa được phép chỉnh project Miro.
2. Kiểm build `npm ci` rồi `npm run build`, output `dist`, phiên bản Node theo dự án và các production VITE_* API URL của CloudStay. Không đưa localhost QA hoặc owner URL vào Pages variables. SPA fallback phải còn hoạt động.
3. Sau BE PASS và trong phiên phát hành được phép, push FE main. Theo dõi đúng production branch deployment, commit SHA/build logs và success/active deployment. Cloudflare Pages Git integration có thể tự build theo push và branch controls. [Cloudflare: Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/).
4. Mở trực tiếp `/rooms`, `/compare`, `/checkout/<fixture>`, `/bookings/<fixture>`, staff/admin deep links; kiểm VI/EN, desktop/mobile, cache/version và console/network. Không coi preview deployment là production đã active.

## Cloud smoke và mở lại traffic

Ghi rõ PASS/FAIL/SKIP từng nhóm: Guest search/filter/compare/detail/calendar; Customer checkout/quote/voucher/result/my-bookings/reschedule/discount lock/MOCK/membership/service/invoice; Receptionist check-in/out/transfer/service; Housekeeping task list; Manager rooms/amenities/promotion/revenue/refund; Admin staff/roles/settings/audit; Support live chat; notification và revoked session/IDOR.

Chỉ dùng phương thức MOCK khi môi trường cloud cho phép và fixture được nhận diện. Không tạo giao dịch tiền thật để thay smoke. Không đánh dấu PASS cho ca chưa chạy. Mở gate sau khi BE/FE đúng SHA, lỗi 500/page error không tăng, pricing/discount và data boundaries đạt; theo dõi logs/metrics sau khi mở.

## Rollback / fix-forward

- Lỗi trước phát hành: giữ production nguyên trạng, sửa local và chạy lại vùng bị ảnh hưởng.
- Deploy code lỗi, schema vẫn 017: giữ maintenance, rollback FE về baseline e016ca5 rồi Booking BE về deployment/image baseline 7c10f36 đã xác minh. Không rollback BE trước khi FE mới đang cần endpoint Thạch đã được rút lại.
- Thạch không thay schema; không down-migrate 001–017. Giữ các booking/reschedule/payment đã commit, không khôi phục DB chỉ để hoàn tác giao diện. Đối chiếu write phát sinh và ưu tiên fix-forward khi cần.
- Nếu backlog Hiền đã apply/đã có write Commerce, không rollback tùy tiện về binary Nam trước 017. Khôi phục backup chỉ theo kế hoạch đã thử và quyết định riêng, đóng write, đối soát toàn bộ giao dịch sau checkpoint.
- Không hard reset/force push, không sửa/xóa ledger, không thay owner/grants hàng loạt, không thao tác database Miro.

## QA local để nghiệm thu

Frontend http://127.0.0.1:5177; Identity 3201, Booking 3202, Notification 3203, PostgreSQL 55437. Docker project `cloudstay-thach-qa`, PG container `cloudstay-thach-qa-pg`. Giữ container và Vite đang chạy. Private config và raw evidence ở `D:/rms/cloudstay-thach-work`; không commit private JSON. Các database fresh/upgrade mới được giữ lại, không reset database nghiệm thu.
