# Implementation plan · 010

## Clarify

- D01 PROPOSED cho tích hợp. Full refund kèm hủy, dùng cửa sổ 24 giờ và kiểm stay khi bảng Operations đã có. Không thay đổi route cancel chung.
- D02 PROPOSED cho tích hợp. Số tiền lấy từ payment, duy nhất theo payment và actor/key, cùng transaction với reversal và outbox.
- D03 PROPOSED cho tích hợp. paid_amount giữ nghĩa số thực thu. Chỉ thêm breakdown khi đã refund; default response của dữ liệu cũ giữ nguyên. Loyalty mở rộng enum signed REVERSAL.
- D04 PROPOSED cho tích hợp. Số 012 tạm, chờ điều phối 006–012 và kiểm checkout/settlement với Platform/Operations.

## Plan và constitution check

Booking Service sở hữu migration additive và HTTP /api/v1, giữ namespace, auth, request ID và quyền cũ. Transaction khóa booking, payment, rồi Membership nếu có EARN. Service order writers cùng khóa booking cha. Dùng constraint PostgreSQL để khóa amount về payment gốc và unique để ngăn hoàn trùng. Dùng outbox BOOKING_CANCELLED đang có; notification chỉ dispatch sau commit. FE dùng Booking HTTP API và design system hiện có. Windows Node/npm chạy unit/build; GitHub Actions cô lập chạy PG17 và Chromium.

## Analyze

FR-01 đến FR-09 đều có AC và case trong test-matrix.md. Rủi ro chính là read stale, thay đổi intent khi retry, lock inversion, cancel vượt ranh giới Operations và tính tiền từ kiểu Number. Giữ cùng key/payload, dùng BigInt/SQL text cho payment/reversal và giữ hợp đồng số nguyên an toàn hiện hữu của Billing. Chặn stay; kiểm hợp đồng check-in và settlement khi tích hợp.
