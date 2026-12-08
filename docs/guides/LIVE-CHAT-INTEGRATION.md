# Tài Liệu Tích Hợp Live Chat Thời Gian Thực (K12)

## 1. Kiến Trúc Tích Hợp Vào Support Center

Live Chat **K12** được tích hợp trực tiếp vào **Customer Support Center (K13/K14)** thay vì tách hệ thống dữ liệu riêng:
- **Schema (`identity-service`, migration `006_live_chat.sql`)**:
  - `identity.support_tickets.channel`: `'TICKET' | 'LIVE_CHAT'`
  - `identity.support_tickets.last_message_at`: thời điểm tin nhắn mới nhất để sắp xếp hội thoại
  - `identity.support_ticket_messages.client_message_id` + partial unique index `(ticket_id, sender_id, client_message_id)`: chống gửi trùng tin nhắn khi reconnect / retry
  - `identity.support_ticket_reads (ticket_id, user_id, last_read_at)`: đếm tin nhắn chưa đọc theo từng người dùng.

---

## 2. Hợp Đồng REST + WebSocket (`/ws/support`)

### REST (`identity-service`, `:3001`)
- `POST /api/v1/support/tickets` — hỗ trợ `channel: 'LIVE_CHAT'`, `initial_message`, `client_message_id` (với `LIVE_CHAT` chỉ cần `initial_message`, không bắt buộc `subject`/`description` dài như ticket truyền thống).
- `GET /api/v1/support/tickets/mine` & `GET /api/v1/support/tickets` — hỗ trợ filter `channel=LIVE_CHAT|TICKET` và `unread_only=true`.
- `GET /api/v1/support/unread-count` — trả `{ unread_messages, unread_tickets }`.
- `POST /api/v1/support/tickets/:id/messages` — nhận `{ body, client_message_id? }`, trả `201` nếu tạo mới hoặc `200 { deduplicated: true }` nếu trùng `client_message_id`.
- `GET /api/v1/support/tickets/:id/messages?after=<ISO>` — đồng bộ tin nhắn bị lỡ sau reconnect.
- `POST /api/v1/support/tickets/:id/read` — đánh dấu đã đọc.

### WebSocket (`ws://<host>:3001/ws/support`)
1. Kết nối phải có `Origin` thuộc `ALLOWED_ORIGINS` / `FRONTEND_ORIGIN`.
2. Bước 1 (bắt buộc trong 5s): client gửi `{ "type": "AUTH", "token": "<JWT>" }`. Server xác thực `verifyJwtTokenAndSession` (kiểm tra `session_version` và `status = ACTIVE`); sai hoặc hết hạn đóng ngay `1008 Policy Violation`. Server xác nhận `{ "type": "AUTH_OK", "user": { "id", "role" } }`.
3. Các lệnh sau `AUTH_OK`:
   - `JOIN_TICKET { ticket_id, after? }` — kiểm tra ownership (`CUSTOMER` chính chủ hoặc staff có `SUPPORT_MANAGE`), tham gia room và đẩy `MISSED_MESSAGES` nếu có `after`.
   - `LEAVE_TICKET { ticket_id }`
   - `SEND_MESSAGE { ticket_id, body, client_message_id? }` — dùng chung nghiệp vụ chống spam (`429 RATE_LIMITED`, burst limit 12 tin / 10s) và deduplication.
   - `MARK_READ { ticket_id }` -> server trả `READ_ACK`.
   - `PING` -> `PONG`.
4. Push realtime từ server chỉ gửi tới đúng chủ sở hữu ticket + nhân viên Support/Admin (`collectAuthorizedRecipients`): `MESSAGE_CREATED`, `TICKET_UPDATED`, `MESSAGE_ACK`, `ERROR`.

---

## 3. Thành Phần Frontend (`MiroCloudFE`)

- `src/realtime/supportSocket.js`: WebSocket client có reconnect backoff `[1000, 2000, 5000, 10000]`, tự động re-join active rooms kèm `after` sau khi nối lại, và phát custom events (`cloudstay:support-message`, `cloudstay:support-ticket-updated`, `cloudstay:support-unread-changed`).
- `src/features/platform/support/LiveChatWidget.jsx`: Floating widget gắn tại `MainLayout.jsx` (Guest nhận CTA đăng nhập/FAQ; Customer tạo chat mới, xem danh sách, gửi optimistic message có trạng thái `Đang gửi / Đã gửi / Gửi lại`, tự fallback REST nếu WS rớt).
- `src/features/platform/support/SupportManagementView.jsx` & `TicketDetailDrawer.jsx`: Hàng đợi realtime cho Support/Manager/Admin có lọc kênh `Live Chat / Ticket` và lọc tin chưa đọc.
