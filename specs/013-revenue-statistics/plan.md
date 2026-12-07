# Plan — Revenue Statistics

## Summary

Dùng một SELECT có bốn aggregation riêng theo thời gian, ghép trên khóa kỳ. Sinh kỳ rỗng từ lịch địa phương. Tính summary, compare và average với BigInt trên hàng trong cùng snapshot. API trả aggregate và bounds có độ chính xác số nguyên. FE lazy page dùng MainLayout, controls native, chart nhẹ và CSV từ payload cùng bộ lọc.

## Technical context

Windows Node.js/npm, Express/Zod/pg, React/Vite/Vitest. Giữ dependency hiện có. Dùng GitHub Actions PostgreSQL 17, đúng source Booking subtree và FE SHA, ba service cùng Chromium production. Bắt đầu từ checkpoint 012 và bảo toàn checkout trước.

## Constitution check

I–II đặc tả và contract trước code, /api/v1 cùng error envelope/tracing. III–IV module Commerce trong Booking, chỉ đọc schema sở hữu và ưu tiên giữ 001–014. V–VII regression + runtime thật, guard reports.read. VIII tận dụng chart CSS và CSV native. IX git worktree nội bộ và không merge/deploy. X kết quả có SHA/workflow/matrix độc lập.

## Artifacts and source

Baseline và quyết định ở cùng thư mục, [contract](contracts/revenue-http.md), [data model](data-model.md) và [quickstart](quickstart.md). Backend ở `src/modules/commerce/` và route hiện tại. Frontend route `/reports/revenue`, một lazy entry. Harness bổ sung tại nhánh test hiện có.
