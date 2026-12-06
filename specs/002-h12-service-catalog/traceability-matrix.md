# Traceability FR–AC–Task–Test — H12

**Trạng thái** Đã triển khai cục bộ · **Coverage thiết kế** 8/8 FR có task triển khai, 13/13 AC có test dự kiến · **Runtime** theo [backlog tích lũy](../005-service-administration/runtime-backlog.md)

ID từ [spec](spec.md), [tasks](tasks.md) và [test matrix](test-matrix.md). Task ở bảng FR là task triển khai behavior hoặc schema. Bảng thứ ba liệt kê mọi task và test nó tạo, sử dụng hoặc lưu evidence.

## FR → AC → task triển khai

| FR | AC | Task triển khai |
| --- | --- | --- |
| FR-001 | AC-01, AC-10 | T006, T008, T010 |
| FR-002 | AC-02, AC-12, AC-13 | T003, T004, T005, T006, T008, T009, T010 |
| FR-003 | AC-03, AC-04, AC-13 | T003, T004, T005, T008, T009, T010 |
| FR-004 | AC-05, AC-06, AC-07, AC-13 | T008, T010 |
| FR-005 | AC-02, AC-08, AC-11 | T004, T009, T010 |
| FR-006 | AC-04, AC-09 | T009, T010 |
| FR-007 | AC-07, AC-10, AC-11, AC-13 | T003, T004, T005, T006, T008, T009, T010 |
| FR-008 | AC-02, AC-12 | T003, T005, T008, T010 |

## AC → test

| AC | Test |
| --- | --- |
| AC-01 | TC-01, TC-19, TC-21 |
| AC-02 | TC-02, TC-15, TC-16, TC-17, TC-18, TC-19, TC-22 |
| AC-03 | TC-03, TC-13, TC-15, TC-18, TC-19 |
| AC-04 | TC-04 kiểm standalone, TC-15/18 kiểm dữ liệu, TC-19 kiểm tích hợp, 003/TC-19 kiểm chuyển sang luồng đặt |
| AC-05 | TC-05, TC-20 |
| AC-06 | TC-06, TC-13, TC-14, TC-16 |
| AC-07 | TC-07, TC-12, TC-20, TC-21 |
| AC-08 | TC-08, TC-18, TC-20 |
| AC-09 | TC-09, TC-20 |
| AC-10 | TC-01, TC-02, TC-10, TC-16, TC-19, TC-21. TC-10 và TC-19 đối chiếu DB để xác nhận bề mặt public chỉ đọc |
| AC-11 | TC-08, TC-11, TC-15, TC-20 |
| AC-12 | TC-02, TC-12, TC-17, TC-18, TC-19, TC-22 |
| AC-13 | TC-03, TC-13, TC-14, TC-15 |

## Task → test và evidence

| Task | Test |
| --- | --- |
| T001 | TC-16, TC-17, TC-21 |
| T002 | TC-16, TC-17, TC-18 |
| T003 | TC-15, TC-16, TC-17, TC-22 |
| T004 | TC-15, TC-18 |
| T005 | TC-02, TC-04, TC-06, TC-22 |
| T006 | TC-01, TC-02, TC-06, TC-07, TC-10 |
| T007 | TC-01, TC-02, TC-04, TC-06, TC-07, TC-10, TC-21, TC-22 |
| T008 | TC-01, TC-02, TC-03, TC-06, TC-07, TC-12, TC-13, TC-14 |
| T009 | TC-02, TC-03, TC-04, TC-08, TC-09, TC-11 |
| T010 | TC-01, TC-05, TC-06, TC-07, TC-09, TC-12, TC-13, TC-14, TC-19, TC-20 |
| T011 | TC-15, TC-16, TC-17, TC-18, TC-22 |
| T012 | TC-01, TC-02, TC-06, TC-07, TC-10, TC-19, TC-22 |
| T013 | TC-09, TC-19, TC-20 |
| T014 | TC-21 |
| T015 | TC-16, TC-17, TC-19, TC-20, TC-21 |

Kết quả này kiểm độ bao phủ tài liệu. Bằng chứng AC trên PostgreSQL và browser chỉ được ghi khi thực thi đúng đích được cấp. [Gate 2 review](gate-2-review.md)
