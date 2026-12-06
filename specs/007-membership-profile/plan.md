# Implementation plan · 007

## Technical context

Express, Zod, pg, PostgreSQL Booking schema, React/Vite, Vitest và Chromium. Worktree BE/FE từ checkpoint 006. Runtime branch giữ bằng chứng 52/52 của `a308fdd`.

## Constitution check

Phạm vi spec-first. Route additive trong Booking Commerce, Identity HTTP contract có sẵn, không import service khác, không sửa schema Identity/Notification. Migration SQL 010 có ledger và cần phối hợp nhóm. Tests unit, HTTP, PostgreSQL, Chromium. Không deploy hoặc sử dụng DB dùng chung.

## Design and work

- Migration tạo table Membership và constraints đúng ownership. Không copy profile hay quyền Identity.
- Commerce controller/repository giữ explicit enroll, read own, state CAS và staff read. Tái sử dụng auth middleware, Identity client, error envelope và request ID. Role check cục bộ theo RBAC contract.
- FE tái sử dụng protected route, Header/account menu, state components, staff layout và dialog hook. API adapter kiểm shape. Giữ chọn/bỏ tham gia qua confirmation, lấy snapshot mới khi lỗi mơ hồ.
- Lab xác minh migration clean/upgrade/rerun, concurrency và unique, quyền, browser end-to-end và 52 case cũ. [Data model](data-model.md) · [Contract](contracts/membership-http.md) · [Quickstart](quickstart.md)
