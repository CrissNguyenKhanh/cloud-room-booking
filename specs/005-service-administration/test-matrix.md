# Test matrix · 005

| Case | Trace | Evidence |
| --- | --- | --- |
| TC-01 | FR-001 · AC-01 | HTTP role matrix, UUID và existing staff order access. |
| TC-02 | FR-002 · AC-02 | HTTP search/status/paging, counts and SQL shape; FE rendering. |
| TC-03 | FR-003 · AC-03–AC-04 | HTTP create/update, VND 0 and int32 bound, strict fields, actor/version, missing ID. |
| TC-04 | FR-004 · AC-05 | URL policy write and safe read/preview. |
| TC-05 | FR-005 · AC-06 | CAS loser and safe refresh, form confirmation. |
| TC-06 | FR-006, FR-008 · AC-07–AC-08 | HTTP fake cross-feature price and availability, public projection and old snapshot. |
| TC-07 | FR-007 · AC-09 | Vitest loading/empty/error/validation and Edge fake HTTP layout. |
| TC-08 | FR-008 · AC-08 | Full regression H02/H12/003/004, syntax and build. |
| TC-09 | FR-005, FR-006 · AC-04, AC-07 | PG clean/upgrade 009 and rerun, legacy metadata, preserved rows. |
| TC-10 | FR-005 · AC-06 | PG two clients updating same version. |
| TC-11 | FR-006 · AC-07–AC-08 | PG update/order row-lock races for price and availability, both lock winners. |
| TC-12 | FR-001, FR-003, FR-007 · AC-01, AC-03, AC-09 | Browser real mode staff/public and placed order with authorized lab. |

TC-09–TC-12 `BLOCKED_ENVIRONMENT` khi chưa được cấp lab.


TC-01–TC-08: local evidence qua HTTP fake, unit, Vitest, kiểm diff và Edge smoke. [Final review](final-review.md).
