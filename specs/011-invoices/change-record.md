# Change record · 011

- API Invoices là additive. Billing, Refunds và Loyalty giữ shape và nghiệp vụ của checkpoint 010. Chứng từ điều chỉnh được ghi từ trigger 013 cùng refund/issue.
- Runtime 010/TC-06 tiếp tục chạy đúng nâng cấp 011→012 qua production runner giới hạn prefix. 011/TC-06 nối tiếp nâng 012→013 với refund, EARN và REVERSAL đã có.
- Mã chứng từ nội bộ theo sequence và có thể gián đoạn khi rollback. Hai thời điểm giao dịch/phát hành và provenance nguồn được kiểm riêng.
