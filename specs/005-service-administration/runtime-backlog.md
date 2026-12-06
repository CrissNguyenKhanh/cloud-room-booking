# Commerce & Membership · Runtime backlog

**44 case duy nhất theo cặp milestone/TC.** Giữ 40 case của checkpoint 004 và thêm 4 case 005. Một lần cấp lab hoặc chuẩn bị fixture có thể phục vụ nhiều case.

| Milestone | Case | Số lượng |
| --- | --- | --- |
| H02 | TC-02–04, TC-06–08, TC-12–13, TC-16–22, TC-24–30, TC-32–33. [Ma trận](../001-h02-payment-mock/test-matrix.md) | 24 |
| H12 | TC-10, TC-15–20, TC-22. [Ma trận](../002-h12-service-catalog/test-matrix.md) | 8 |
| 003 | TC-16–19. [Ma trận](../003-service-ordering/test-matrix.md) | 4 |
| 004 | TC-13–16. [Backlog 004](../004-service-order-management/runtime-backlog.md) | 4 |
| 005 | TC-09 clean/upgrade 009; TC-10 CAS đồng thời; TC-11 order/catalog price và availability race; TC-12 browser real-mode. [Ma trận](test-matrix.md) | 4 |

**Trạng thái** `BLOCKED_ENVIRONMENT`. Cần lab PostgreSQL riêng có quyền migration, fixture và cleanup. Dùng Neon branch từ nguồn test do owner cấp hoặc PostgreSQL service container trong workflow GitHub Actions đã được cấp quyền. CI container cần runner Linux/Ubuntu. Chưa có workflow hoặc đích 005 được ủy quyền, nên chưa kích hoạt chạy. Hai hướng không yêu cầu cài Docker trên máy Hiền. [Neon branching](https://neon.com/docs/introduction/branching) · [GitHub Actions PostgreSQL service containers](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers).
