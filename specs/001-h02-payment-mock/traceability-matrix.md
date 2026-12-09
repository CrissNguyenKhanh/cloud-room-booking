# Traceability FR–AC–Task–Test — H02

**Trạng thái** Đã triển khai cục bộ · **Coverage thiết kế** 9/9 FR có AC và task triển khai, 18/18 AC có ít nhất một test dự kiến · **Nghiệm thu runtime** `BLOCKED_ENVIRONMENT`

FR/AC giữ nguyên ID từ [spec](spec.md). Task ID lấy từ [tasks](tasks.md), test ID lấy từ [test matrix](test-matrix.md). Task triển khai là thay đổi hành vi hoặc rào chắn. Task test/evidence được liệt kê ở bảng riêng phía dưới để các bước tài liệu không thay thế coverage triển khai.

## FR → AC → task triển khai

| FR | AC từ spec | Task triển khai |
| --- | --- | --- |
| FR-001 | AC-01, AC-12 | T005, T011 |
| FR-002 | AC-02, AC-03, AC-07, AC-08, AC-16 | T010, T011 |
| FR-003 | AC-04, AC-06, AC-15 | T007, T011 |
| FR-004 | AC-05, AC-06, AC-11, AC-14, AC-18 | T005, T007, T009, T011 |
| FR-005 | AC-07, AC-08, AC-15, AC-16 | T009, T010, T011 |
| FR-006 | AC-09, AC-10, AC-11, AC-12, AC-14 | T005, T007, T008, T010, T011 |
| FR-007 | AC-02, AC-03, AC-04, AC-13, AC-18 | T004, T005 |
| FR-008 | AC-13, AC-14 | T004, T005, T008 |
| FR-009 | AC-17, AC-18 | T007, T008 |

## AC → test dự kiến

| AC | Test |
| --- | --- |
| AC-01 | TC-01, TC-32 |
| AC-02 | TC-02, TC-29, TC-30, TC-32, TC-34 |
| AC-03 | TC-03, TC-32 |
| AC-04 | TC-04, TC-32 |
| AC-05 | TC-05, TC-06, TC-07, TC-27, TC-31 |
| AC-06 | TC-04, TC-06, TC-08, TC-26, TC-30, TC-33, TC-34 |
| AC-07 | TC-09, TC-14, TC-16, TC-31, TC-32 |
| AC-08 | TC-10, TC-11, TC-12, TC-13 |
| AC-09 | TC-17, TC-34 |
| AC-10 | TC-18, TC-34 |
| AC-11 | TC-07, TC-08, TC-09, TC-12, TC-20 |
| AC-12 | TC-01, TC-02, TC-21, TC-29, TC-30, TC-32, TC-34 |
| AC-13 | TC-04, TC-22, TC-23 |
| AC-14 | TC-19, TC-24 |
| AC-15 | TC-13, TC-14, TC-15, TC-31 |
| AC-16 | TC-11, TC-12, TC-13, TC-15, TC-31, TC-34 |
| AC-17 | TC-16, TC-26, TC-28, TC-33 |
| AC-18 | TC-19, TC-22, TC-25, TC-27, TC-28, TC-33 |

## Task → các test sẽ tạo hoặc dùng làm bằng chứng

| Task | Test |
| --- | --- |
| T001 | TC-29, TC-30, TC-32 |
| T002 | TC-23, TC-29, TC-30 |
| T003 | TC-03, TC-04, TC-22, TC-23 |
| T004 | TC-02, TC-03, TC-22, TC-23 |
| T005 | TC-04, TC-06, TC-07, TC-08, TC-21, TC-22 |
| T006 | TC-06, TC-07, TC-16, TC-19, TC-25, TC-26, TC-27, TC-28, TC-33 |
| T007 | TC-08, TC-18, TC-19, TC-25, TC-26, TC-27, TC-28, TC-33 |
| T008 | TC-16, TC-26, TC-28 |
| T009 | TC-05, TC-14, TC-15, TC-31 |
| T010 | TC-10, TC-11, TC-12, TC-13, TC-17, TC-31, TC-34 |
| T011 | TC-01, TC-03, TC-04, TC-05, TC-09, TC-10, TC-11, TC-14, TC-15, TC-16, TC-31, TC-32 |
| T012 | TC-02, TC-03, TC-04, TC-06, TC-08, TC-17, TC-18, TC-19, TC-20, TC-21, TC-24, TC-26, TC-33, TC-34 |
| T013 | TC-06, TC-07, TC-16, TC-17, TC-18, TC-19, TC-22, TC-25, TC-26, TC-27, TC-28, TC-33 |
| T014 | TC-29, TC-30 |
| T015 | TC-09, TC-10, TC-12, TC-13, TC-14, TC-32 |
| T016 | TC-34 |
| T017 | TC-29, TC-30, TC-32, TC-34 |
| T018 | TC-34 |

Coverage là kết quả đối chiếu tài liệu Gate 2. Các case `PG` và `Browser` chỉ có bằng chứng nghiệm thu trên đích PostgreSQL test đã được cấp. Docker build và xác minh triển khai là bằng chứng riêng do Thạch phụ trách. [Gate 2 review](gate-2-review.md)
