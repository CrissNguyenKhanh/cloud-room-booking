# Invoice HTTP contract · 011

| Method | Route | Quyền |
| --- | --- | --- |
| GET | /api/v1/invoices/me?booking_id=&page=&limit= | Own USER/CUSTOMER và ADMIN fallback. |
| GET | /api/v1/invoices/me/:id | Own, UUID; 404 khi khác chủ. |
| GET | /api/v1/invoices/staff/payments?q=&filter=&page=&limit= | RECEPTIONIST/MANAGER/ADMIN. Lọc ALL/ELIGIBLE/ISSUED. q theo mã booking, mã chứng từ hoặc UUID payment. |
| GET | /api/v1/invoices/staff/:id | payments.read. |
| POST | /api/v1/invoices/staff/payments/:id | payments.manage, body rỗng. 201 lần đầu, 200 cùng chứng từ khi replay. |

GET list phân trang created/issued DESC và UUID tie-break. Detail trả document bất biến, related và reconciliation từ cùng statement. Tiền VND là chuỗi số nguyên. Credit amount dương, net = gross − refunded. POST theo natural intent Payment UUID, trả data của chứng từ gốc, gồm Idempotency-Replayed khi phát hành lại. Không nhận số tiền client. 409 INVOICE_PAYMENT_NOT_ELIGIBLE với payment chưa SUCCEEDED hoặc provider/currency ngoài policy. Giữ no-store, envelope và X-Request-Id. Billing/Refunds/Loyalty route cũ giữ contract.
