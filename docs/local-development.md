# Local development (Windows PowerShell)

Hướng dẫn chạy Backend CloudStay 2.0 trên môi trường local cô lập (không dùng database Neon production).

## 1. Chạy toàn bộ bằng Docker Compose (`compose.local.yaml` hoặc `compose.yaml`)

Yêu cầu: Docker Desktop đang chạy.

```powershell
# Kiểm tra cấu hình compose cô lập
docker compose -f compose.local.yaml --env-file .env.docker.local config --quiet

# Khởi động PostgreSQL cô lập (port 5434) và 3 microservice (3001, 3002, 3003)
docker compose -f compose.local.yaml --env-file .env.docker.local up --build

# Kiểm tra trạng thái container và health endpoints
docker compose -f compose.local.yaml --env-file .env.docker.local ps
.\scripts\smoke-test.ps1
```

Dừng hệ thống (giữ nguyên Docker volume):

```powershell
docker compose -f compose.local.yaml --env-file .env.docker.local down
```

## 2. Chạy migration & seed demo accounts an toàn (Local/Test)

> Không bao giờ chạy `SEED_DEMO_ACCOUNTS=true` lên database Neon production. Script `seed.js` sẽ từ chối chạy nếu `NODE_ENV=production` hoặc database host không phải local (`localhost`, `127.0.0.1`, `::1`, `postgres`, `host.docker.internal`).

```powershell
# Chạy migrations (theo thứ tự từng service)
npm --prefix services/identity-service run migrate
npm --prefix services/booking-service run migrate
npm --prefix services/notification-service run migrate

# Seed phòng mẫu cho Booking Service
npm --prefix services/booking-service run seed

# Seed tài khoản demo 6 role cho Identity Service (đặt mật khẩu qua env)
$env:SEED_DEMO_ACCOUNTS = "true"
$env:SEED_DEMO_ADMIN_PASSWORD = "replace-with-local-admin-pass"
$env:SEED_DEMO_MANAGER_PASSWORD = "replace-with-local-manager-pass"
$env:SEED_DEMO_RECEPTIONIST_PASSWORD = "replace-with-local-receptionist-pass"
$env:SEED_DEMO_HOUSEKEEPING_PASSWORD = "replace-with-local-housekeeping-pass"
$env:SEED_DEMO_SUPPORT_PASSWORD = "replace-with-local-support-pass"
$env:SEED_DEMO_CUSTOMER1_PASSWORD = "replace-with-local-customer1-pass"
$env:SEED_DEMO_CUSTOMER2_PASSWORD = "replace-with-local-customer2-pass"
npm --prefix services/identity-service run seed
```

Các tài khoản demo được tạo (idempotent với `ON CONFLICT DO NOTHING`, không ghi đè mật khẩu cũ):
- `admin@cloudstay.local` (`ADMIN`)
- `manager@cloudstay.local` (`MANAGER`)
- `receptionist@cloudstay.local` (`RECEPTIONIST`)
- `housekeeping@cloudstay.local` (`HOUSEKEEPING`)
- `support@cloudstay.local` (`SUPPORT`)
- `customer1@cloudstay.local` (`CUSTOMER`)
- `customer2@cloudstay.local` (`CUSTOMER`)

## 3. Chạy kiểm thử và kiểm tra cú pháp (không cần PostgreSQL)

```powershell
npm run check
npm test
```

## 4. Ports mặc định

- `identity-service`: `http://localhost:3001`
- `booking-service`: `http://localhost:3002`
- `notification-service`: `http://localhost:3003` (WebSocket: `ws://localhost:3003/ws`)
