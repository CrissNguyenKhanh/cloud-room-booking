# Targeted audit · Membership Profile 007

**Owner** Hiền · BE `876eadc7010bcf6eba8794ba88e87b0d0e4b6eff` · FE `fb1ca87509fae0190b7d84086b6a65854b65d4df` · Runtime `a308fdd721faa6b0efedc560ae53938137467274`.

| Bằng chứng | Kết luận |
| --- | --- |
| Constitution I–X và roadmap Commerce | Tách service ownership, migration có version, kiểm chứng theo SHA. Checkpoint 006 đã nghiệm thu 52/52 runtime nội bộ. |
| Handoff và module boundaries tại `ad547e6` | Membership nghiệp vụ thuộc Booking/Commerce, namespace `/api/v1/membership*`. Identity giữ danh tính, credential và profile. Loyalty là 008, tier và benefit là 009. Handoff chưa định nghĩa tự động tham gia hay staff thay đổi trạng thái. |
| Auth / RBAC / API conventions tại `ad547e6` | CUSTOMER có `membership.read_own`, MANAGER có `membership.manage`, ADMIN fallback. Không có permission ghi cho enrollment customer. JWT còn hạn, envelope và request ID dùng contract có sẵn. |
| Identity 006 `routes/index.js`, `identity-controller.js`, migration 001 | `GET /api/v1/users/me` có sẵn. `GET /internal/v1/users/:id/status` nhận `X-Service-Key` và trả id, role, status. 006 chưa có session_version ở endpoint này, chỉ provision USER/ADMIN. Overlay Platform có normalization USER → CUSTOMER và session_version. |
| Booking 006 `service-clients.js`, `middleware/auth.js`, migrations 001–009 | Có HTTP client kiểm tài khoản ACTIVE, auth stateless xác minh JWT expiry, chưa có bảng hay API Membership. Có thể kiểm profile role hiện hành trước mutation, còn thu hồi session đầy đủ phụ thuộc baseline Platform. |
| FE 006 `Header.jsx`, `App.jsx`, `ProtectedRoute.jsx` | Account menu, protected routes, staff commerce layout và dialog hook đã có. Chưa có trang profile riêng hoặc Membership trên checkpoint. Thêm entry từ menu tài khoản và staff Commerce trong design system hiện có. |
| Git refs sau fetch và ledger lab 006 | Booking checkpoint dùng 001–009, các refs quan sát không có 010. `origin/feat/nam-ops-foundation` có số 004 cho Operations. Dùng `010_memberships.sql` tạm, kiểm lại ledger clean/upgrade/rerun trong lab. |

[Constitution](../../.specify/memory/constitution.md) · [Roadmap](../../docs/commerce-membership-roadmap.md) · [Handoff Commerce](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/team/HIEN-COMMERCE-HANDOFF.md) · [Module boundaries](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/MODULE-BOUNDARIES.md) · [Auth contract](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/AUTH-CONTRACT.md) · [RBAC](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/ROLE-PERMISSION-MATRIX.md) · [API conventions](https://github.com/CrissNguyenKhanh/cloud-room-booking/blob/ad547e6d26e602120cb97d99b0c26deeafa26037/docs/contracts/API-CONVENTIONS.md)
