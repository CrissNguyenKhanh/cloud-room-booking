# Research · 005

- **RBAC** ad547e6 cho RECEPTIONIST services.manage chủ yếu tại quầy cho orders. Catalog writes tác động giá mới, quyết định giữ MANAGER/ADMIN tại module Commerce; không sửa policy dùng chung.
- **Concurrency** PATCH dùng một UPDATE có version predicate và tăng version cùng actor/time. PostgreSQL serialize update trên hàng catalog với FOR SHARE của 003. Writer không chạm booking; 003 có booking → service nên không tạo lock đảo chiều. Pre-check trong FE không thay server.
- **Projection** Giữ H12 mapper và host allowlist. Staff list cũng lọc URL để URL legacy có credential không ra response. Tách bằng namespace /services/admin. Summary dùng cùng snapshot với page và độc lập filter.
- **UX** MainLayout + ProtectedRoute riêng, tái sử dụng bảng, form/modal, focus, loading/error và formatter. Khi mutation mơ hồ, giữ vòng đọc lại trước lần ghi tiếp theo.
- **Runtime** Neon branch test đã cấp hoặc PostgreSQL service container của GitHub Actions trên workflow được owner duyệt. Checkout hiện chưa có lab/ủy quyền cho cả hai. Không cài Docker local hoặc chạy remote workflow. 009 tạm, 006–008 không sửa.
