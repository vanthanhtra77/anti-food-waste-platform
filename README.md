# EcoRescue — Hệ thống Bán và Giải cứu Thực phẩm Cận ngày (Anti-Food Waste Platform)

[![CI](https://github.com/vanthanhtra77/anti-food-waste-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/vanthanhtra77/anti-food-waste-platform/actions/workflows/ci.yml)

> **Kho mã nguồn chính thức (GitHub):** https://github.com/vanthanhtra77/anti-food-waste-platform  
> **Phiên bản hiện tại:** `v1.1.0` (Production-Hardened DevOps & Observability; Release Tag Giai đoạn 5: [`v1.0.0`](https://github.com/vanthanhtra77/anti-food-waste-platform/releases/tag/v1.0.0))  
> **Học phần:** Thực hành Chuyên ngành Công nghệ Phần mềm (SEPR)  
> **Sinh viên thực hiện:** Văn Thanh Trà — **MSV:** `4651050286`  
> **Giảng viên hướng dẫn:** ThS. Phạm Văn Việt

---

## 1. Tổng quan dự án

**EcoRescue (Anti-Food Waste Platform)** là nền tảng thương mại điện tử O2O kết nối các tiệm bánh, siêu thị mini, cửa hàng thực phẩm với người tiêu dùng nhằm thanh lý thực phẩm cận hạn sử dụng (giảm 50%–70%), tuân thủ nghiêm ngặt quy định An toàn vệ sinh thực phẩm (ATVSTP) và áp dụng mô hình **tự đến nhận hàng (Self-Pickup) + thanh toán tiền mặt COD tại quầy** thông qua vé QR ký số **HMAC-SHA256**.

### Các điểm nhấn kỹ thuật & nghiệp vụ cốt lõi (BR-01 .. BR-08)
- **Đặt giữ chỗ nguyên tử chống Race Condition & Deadlock (BR-01, BR-02, BR-03):** Khóa bi quan 3 bảng (`SELECT ... FOR UPDATE`) theo thứ tự chuẩn tắc `users → pickup_slots → products` trong transaction ACID InnoDB + cơ chế `Idempotency-Key`.
- **Bảo toàn tồn kho 4 trạng thái (BR-03):** Ràng buộc cứng ở tầng CSDL MySQL 8.0 (`CHECK`):
  `initial_stock = available_stock + reserved_stock + sold_stock + expired_unsold_stock`.
- **Thu hồi khẩn cấp ATVSTP (BR-04):** Chuyển ngay sản phẩm sang `RECALLED`, hủy hàng loạt đơn `PENDING` sang `CANCELLED_BY_SAFETY` (0 lỗi phạt cho khách hàng) và chuyển toàn bộ tồn kho chưa bán sang `expired_unsold_stock`.
- **Ma trận Hủy đơn đa tác nhân (BR-05):** Hủy miễn phí (`NOW <= slot_end - 30m`), hủy muộn (`> slot_end - 30m`, +1 lỗi `LATE_CANCEL`), cửa hàng hủy (`CANCELLED_BY_MERCHANT`).
- **Quy trình Check-in QR 2 bước chống quét nhầm (BR-07, BR-08):** Bước 1 (`verify-qr`) chỉ xác thực chữ ký HMAC-SHA256 (`crypto.timingSafeEqual`) & quyền sở hữu chi nhánh (giữ nguyên `PENDING`); Bước 2 (`confirm-handover`) thu COD và chốt `COMPLETED`.
- **Expiration Worker tự động & lũy đẳng (UC-14, BR-06):** Chạy định kỳ mỗi 60 giây với `FOR UPDATE SKIP LOCKED` + `INSERT IGNORE` trên `UNIQUE(order_id)` ở `penalty_logs`; tự động khóa quyền đặt giữ 7 ngày khi đủ 3 vi phạm `ACTIVE` trong 30 ngày và hỗ trợ Admin miễn giảm phạt (`waive`).
- **Đồng bộ đồng hồ máy chủ (Server Clock Skew):** Mọi response đính kèm header `X-Server-Time` / `X-Server-Timestamp` để đồng bộ đếm ngược phía Frontend.
- **Chuẩn báo lỗi IETF RFC 7807:** Mọi lỗi nghiệp vụ trả về định dạng `application/problem+json`.
- **Cấu hình Fail-Fast & Observability (v1.1.0):** Kiểm tra bắt buộc độ mạnh bí mật (`>= 32` ký tự, chặn fallback/placeholder) khi `NODE_ENV=production`; truy vết request bằng `X-Request-Id`, ghi Structured JSON logs, xuất telemetry `/api/v1/health` và `/api/v1/metrics` (JSON & Prometheus exposition format).

---

## 2. Kiến trúc hệ thống

```text
5. lập trình/
├── .dockerignore                  # Loại trừ node_modules, tests, coverage, .env khỏi build context
├── .env.example                   # Mẫu biến môi trường chuẩn cho Docker Compose v2
├── .editorconfig                  # Quy chuẩn định dạng tệp thống nhất (UTF-8, LF, 2 spaces)
├── .prettierrc & .prettierignore  # Cấu hình định dạng mã nguồn Prettier toàn dự án
├── .github/
│   ├── pull_request_template.md   # Mẫu Pull Request chuẩn kèm Checklist BR-01..BR-08
│   └── workflows/ci.yml           # GitHub Actions CI 4 jobs (Lint, Build, MySQL Tests, Docker Smoke)
├── docs/
│   └── CODING_CONVENTIONS.md      # Chuẩn đặt tên, kiến trúc phân lớp, locking order & review checklist
├── database/
│   └── schema.sql                 # DDL 8 bảng InnoDB (FK, UNIQUE, CHECK BR-03) + baseline seed
├── backend/
│   ├── .dockerignore              # Tối ưu kích thước Docker image cho Backend/Worker
│   ├── .env.example               # Biến môi trường cục bộ Backend (kèm TRUST_PROXY, LOG_LEVEL, METRICS_ENABLED)
│   ├── Dockerfile                 # Node 22 Alpine, non-root USER node, tích hợp HEALTHCHECK (:4000)
│   ├── eslint.config.js           # ESLint v9 flat config (CommonJS, Node/Jest, --max-warnings 0)
│   ├── scripts/
│   │   └── smokeTest.js           # Kiểm thử khói 7 bước sau triển khai (API + Prometheus + Auth + SPA)
│   ├── src/
│   │   ├── config/                # env.js (validateEnv fail-fast), Singleton mysql2/promise pool (db.js)
│   │   ├── database/              # seed.js (Bcrypt thực + mốc thời gian động theo NOW())
│   │   ├── middlewares/           # requestMonitor, auth, rbac, serverTime, idempotency, RFC 7807 errorHandler
│   │   ├── modules/               # Layered: routes -> controller -> service -> repository
│   │   │   ├── auth/              # Dual JWT (Access 15m + HttpOnly Refresh 7d Rotation)
│   │   │   ├── discovery/         # Haversine GPS nearby search & product detail
│   │   │   ├── orders/            # 3-table pessimistic lock reserve, ticket, BR-05 cancel
│   │   │   ├── checkin/           # 2-step HMAC-SHA256 QR verify & COD handover
│   │   │   ├── merchant/          # POS dashboard, 4-state inventory, recall, pickup slots
│   │   │   ├── admin/             # Platform analytics, store approval, categories, waive
│   │   │   ├── categories/        # Public active categories
│   │   │   └── reviews/           # Verified COMPLETED-order reviews
│   │   ├── routes/v1.js           # Central /api/v1 router (kèm /health & /metrics JSON/Prometheus)
│   │   ├── utils/                 # problemDetails, qrCrypto, haversine, timeUtils
│   │   └── worker/                # expirationWorker.js (SKIP LOCKED 60s cron + telemetry getWorkerStatus)
│   └── tests/                     # 12 bộ test Jest (5 Unit + 7 MySQL Integration = 49 test cases)
├── frontend/
│   ├── .dockerignore              # Loại trừ node_modules, dist, .env khỏi build context
│   ├── .env.example               # Biến môi trường Vite (VITE_API_BASE_URL=/api/v1)
│   ├── Dockerfile                 # Multi-stage: Node 22 Vite build -> Nginx 1.27 Alpine + HEALTHCHECK
│   ├── eslint.config.js           # ESLint v9 flat config (ESM, React 18, React Hooks)
│   └── src/                       # React 18 + Vite 5 + Tailwind CSS 3 SPA (4 phân hệ + 6 Unit Tests)
├── nginx/nginx.conf               # Reverse proxy /api/ -> backend:4000, /nginx-health, security headers, cache /assets/
└── docker-compose.yml             # Triển khai 4 containers (mysql, backend, worker, nginx) trên mạng afw_net
```

---

## 3. Yêu cầu môi trường (Prerequisites)

- **Node.js:** `v20+` (đã kiểm chứng trên `v24.15.0` & `npm 11.12.1`; CI & Docker chạy trên Node `22`)
- **MySQL Server:** `8.0+` (đã kiểm chứng trên `MySQL 8.0.46 InnoDB`, cổng `3306`)
- **Docker Engine / Docker Compose v2:** khuyến nghị cho triển khai đóng gói 4 container (CI kiểm chứng tự động trên `ubuntu-latest`)
- **Git:** `2.40+` (đã kiểm chứng trên `Git 2.54.0`)

---

## 4. Bảng cấu hình biến môi trường (Environment Variables)

Dự án tách bạch cấu hình theo 3 mẫu tệp `.env.example` (gốc Docker Compose, `backend/.env.example`, `frontend/.env.example`):

| Biến môi trường | Phạm vi | Mặc định (Dev) | Bắt buộc ở Production | Mô tả |
|---|---|---|---|---|
| `PORT` | Backend | `4000` | Có (`4000`) | Cổng lắng nghe HTTP của Express API |
| `NODE_ENV` | Backend / Worker | `development` | Có (`production`) | Chế độ vận hành; `production` kích hoạt fail-fast `validateEnv()` |
| `APP_VERSION` | Backend | `package.json` (`1.1.0`) | Tùy chọn | Phiên bản dịch vụ hiển thị ở `/api/v1/health` và `/api/v1/metrics` |
| `DB_HOST` / `DB_PORT` | Backend / Worker | `127.0.0.1` / `3306` | Có (`mysql` / `3306`) | Máy chủ và cổng MySQL 8.0 InnoDB |
| `DB_USER` / `DB_NAME` | Backend / Compose | `root` / `anti_food_waste_db` | Có | Tài khoản và tên cơ sở dữ liệu |
| `DB_PASSWORD` | Backend / Compose | `tra123` (dev) | **Bắt buộc (khác rỗng)** | Mật khẩu kết nối MySQL 8.0 |
| `JWT_ACCESS_SECRET` | Backend / Compose | *(dev fallback)* | **Bắt buộc (`>= 32` ký tự)** | Khóa ký Access Token (cấm chuỗi `change_me`/`fallback`) |
| `JWT_REFRESH_SECRET` | Backend / Compose | *(dev fallback)* | **Bắt buộc (`>= 32` ký tự)** | Khóa ký Refresh Token xoay vòng (cấm chuỗi `change_me`/`fallback`) |
| `QR_HMAC_SECRET` | Backend / Worker | *(dev fallback)* | **Bắt buộc (`>= 32` ký tự)** | Khóa ký vé QR HMAC-SHA256 chống giả mạo |
| `CORS_ORIGIN` | Backend / Compose | `http://localhost:5173` | Có (`http://localhost`) | Danh sách origin được phép gọi API (phân tách dấu phẩy) |
| `TRUST_PROXY` | Backend / Compose | `0` (dev) / `1` (prod) | Khuyến nghị `1` | Số tầng reverse proxy tin cậy (Nginx) để lấy đúng `req.ip` |
| `LOG_LEVEL` | Backend / Worker | `debug` (dev) / `info` (prod) | Khuyến nghị `info` | Mức log (`debug`, `info`, `silent`) cho Structured JSON logs |
| `METRICS_ENABLED` | Backend / Compose | `true` | Tùy chọn (`true`/`false`) | Bật/tắt endpoint `GET /api/v1/metrics` |
| `WORKER_ENABLED` | Backend / Worker | `true` | `"false"` (API) / `"true"` (Worker) | Tách riêng Expiration Worker ra container độc lập khi dùng Docker |
| `BACKEND_PORT` / `NGINX_PORT` | Docker Compose | `4000` / `80` | Tùy chọn | Cổng ánh xạ ra host của Backend API và Nginx Reverse Proxy |
| `TZ` | Docker Compose | `Asia/Ho_Chi_Minh` | Khuyến nghị `+07:00` | Múi giờ chuẩn cho MySQL, Backend và Worker |
| `VITE_API_BASE_URL` | Frontend (Vite) | `/api/v1` | Tùy chọn (`/api/v1`) | Tiền tố URL gọi Backend API (qua Nginx reverse proxy hoặc domain riêng) |

---

## 5. Hướng dẫn cài đặt & chạy cục bộ (Local Development)

### Bước 1: Chuẩn bị cấu hình Backend & Frontend (`.env`)
```powershell
cd "backend"
Copy-Item .env.example .env
# Kiểm tra DB_HOST=127.0.0.1, DB_PORT=3306, DB_USER=root, DB_PASSWORD=tra123, DB_NAME=anti_food_waste_db
```
*(Tùy chọn cho Frontend)*: `Copy-Item frontend\.env.example frontend\.env` nếu muốn tùy biến `VITE_API_BASE_URL`.

### Bước 2: Cài đặt thư viện & Khởi tạo CSDL động (`db:seed`)
```powershell
cd "backend"
npm install
npm run db:seed
```
Lệnh `npm run db:seed` sẽ tự động thực thi `database/schema.sql`, băm mật khẩu thật bằng Bcrypt (`Password@123`), dịch chuyển động hạn sử dụng sản phẩm & khung giờ `pickup_slots` theo thời điểm hiện tại (`NOW()`) và sinh mã băm `qr_token_hash` HMAC-SHA256 hợp lệ cho các đơn `PENDING` mẫu.

### Bước 3: Chạy Backend API (Cổng `4000`)
```powershell
cd "backend"
npm run dev
# Hoặc chạy production (yêu cầu secrets >= 32 ký tự): npm start
# Kiểm tra sức khỏe & metrics:
#   http://127.0.0.1:4000/api/v1/health
#   http://127.0.0.1:4000/api/v1/metrics
#   http://127.0.0.1:4000/api/v1/metrics?format=prometheus
```
> *Lưu ý:* Expiration Worker có thể chạy tích hợp trong Backend (`WORKER_ENABLED=true`), chạy 1 chu kỳ (`npm run worker`), hoặc chạy daemon độc lập (`npm run worker:daemon`).

### Bước 4: Chạy Frontend SPA (Cổng `5173`)
Mở terminal mới:
```powershell
cd "frontend"
npm install
npm run dev
# Truy cập ứng dụng tại: http://localhost:5173
```
Build bản production:
```powershell
cd "frontend"
npm run build
```

---

## 6. Triển khai đóng gói Docker Compose v2 (Kiến trúc 4 Container)

Hệ thống được chuẩn hóa đóng gói theo kiến trúc **4 container tách biệt** trên mạng nội bộ `afw_net` (`bridge`), có `healthcheck` phụ thuộc tuần tự và xoay vòng log `json-file` (`max-size: 10m`, `max-file: 3`):

1. **`afw_mysql` (`mysql:8.0`)**: Lưu trữ bền vững qua volume `mysql_data`, tự động nạp `database/schema.sql`, healthcheck `mysqladmin ping -h 127.0.0.1 -u root -p$$MYSQL_ROOT_PASSWORD --silent`.
2. **`afw_backend` (`backend/Dockerfile`)**: Node 22 Alpine chạy với non-root `USER node`, `WORKER_ENABLED=false`, `TRUST_PROXY=1`, khởi động sau khi `mysql` healthy, healthcheck HTTP `GET /api/v1/health`.
3. **`afw_worker` (`backend/Dockerfile`)**: Chạy lệnh `npm run worker:daemon` (`--daemon` cron mỗi 60 giây), healthcheck tiến trình `pgrep -f expirationWorker.js`.
4. **`afw_nginx` (`frontend/Dockerfile`)**: Multi-stage build (Stage 1 Node 22 `vite build` → Stage 2 `nginx:1.27-alpine` nhúng sẵn `nginx/nginx.conf` và `/usr/share/nginx/html`), khởi động sau khi `backend` healthy, healthcheck `GET /nginx-health`.

```bash
# 1. Tạo tệp .env từ mẫu và thay thế các secret >= 32 ký tự
cp .env.example .env

# 2. Build & khởi chạy toàn bộ 4 container
docker compose up -d --build

# 3. Nạp dữ liệu demo động (Bcrypt + mốc thời gian thực)
npm --prefix backend run db:seed

# 4. Chạy Smoke Test 7 bước qua cổng Nginx (:80)
API_BASE_URL=http://127.0.0.1/api/v1 FRONTEND_URL=http://127.0.0.1 node backend/scripts/smokeTest.js
```
- Frontend & Reverse Proxy (Nginx): `http://localhost:80` (Liveness: `http://localhost/nginx-health`)
- Backend API: `http://localhost:4000/api/v1` (hoặc qua Nginx `http://localhost/api/v1`)
- MySQL 8.0: cổng `3306`

---

## 7. Giám sát & Quan sát hệ thống (Observability & Smoke Test)

### Các điểm cuối giám sát (Monitoring Endpoints)
- **`GET /api/v1/health`**: Kiểm tra kết nối MySQL (`SELECT 1`), trả `db_latency_ms`, `version`, `environment`, `uptime_seconds`, `memory_mb` (`rss`, `heap_used`, `heap_total`), trạng thái `worker` (`running`, `scheduled`, `total_cycles`, `total_errors`, `last_run_at`, `last_stats`). Trả HTTP `503` chuẩn RFC 7807 nếu mất kết nối DB.
- **`GET /api/v1/metrics`**: Trả JSON telemetry gồm thống kê tiến trình, tổng số request, số request đang xử lý (`in_flight`), phân nhóm mã HTTP (`2xx`/`3xx`/`4xx`/`5xx`), độ trễ (`avg`, `max`, `last`), `top_routes` đã chuẩn hóa tham số, và trạng thái Expiration Worker.
- **`GET /api/v1/metrics?format=prometheus`**: Xuất chuẩn `text/plain; version=0.0.4; charset=utf-8` sẵn sàng cho Prometheus scrape (`afw_process_uptime_seconds`, `afw_process_memory_rss_bytes`, `afw_http_requests_total`, `afw_http_requests_by_status_total`, `afw_http_request_duration_ms_avg`, `afw_worker_cycles_total`, `afw_worker_errors_total`).
- **Truy vết & Log JSON có cấu trúc:** Middleware `requestMonitor.js` tự động sinh hoặc kế thừa header `X-Request-Id` và xuất log JSON 1 dòng `{ timestamp, level, request_id, method, path, status, duration_ms, ip }`.

### Kiểm thử khói sau triển khai (Production Smoke Test)
```powershell
cd "backend"
npm run smoke
# Hoặc kiểm thử toàn chuỗi qua Nginx:
# $env:API_BASE_URL="http://127.0.0.1/api/v1"; $env:FRONTEND_URL="http://127.0.0.1"; npm run smoke
```
Kịch bản `backend/scripts/smokeTest.js` kiểm chứng tự động 7 điểm chạm cốt lõi:
1. `GET /health` (`200`, `db=connected`, `db_latency_ms >= 0`, `X-Server-Time`, `X-Request-Id`).
2. `GET /metrics` (`200`, có `http.total_requests` & `worker`).
3. `GET /metrics?format=prometheus` (`200`, `text/plain`, có `afw_http_requests_total`).
4. `GET /categories` (`200`, trả danh mục đang hoạt động).
5. `GET /products/nearby?lat=10.7769&lng=106.7009&radius=5` (`200`, danh sách món theo Haversine).
6. `POST /auth/login` (`customer.tra@gmail.com` / `Password@123` → `200`, `access_token` + `Set-Cookie: refresh_token`).
7. `GET ${FRONTEND_URL}` *(khi truyền `FRONTEND_URL`)* → `200`, chứa `<div id="root">`.

---

## 8. Tài khoản Demo Chấm điểm

Mật khẩu chung cho toàn bộ tài khoản mẫu: **`Password@123`**

| Vai trò | Email | Mật khẩu | Mô tả kịch bản kiểm thử |
|---|---|---|---|
| **Customer (Hoạt động)** | `customer.tra@gmail.com` | `Password@123` | Khám phá món Haversine, đặt giữ chỗ, mở vé QR (có sẵn Đơn #1 `PENDING`), hủy đơn & đánh giá |
| **Customer (Bị khóa BR-06)** | `customer.tuan@gmail.com` | `Password@123` | Đang tích lũy 3/3 lỗi trong 30 ngày (`penalty_until = NOW() + 5 ngày`), kiểm thử chặn đặt giữ HTTP `403` |
| **Merchant (Tous Les Jours Q1)** | `owner.touslesjours@gmail.com` | `Password@123` | Cổng thu ngân POS: Quét QR 2 bước cho Đơn #1/#2, quản lý kho 4 trạng thái, tạo slot & thu hồi ATVSTP |
| **Merchant (Genshai L81)** | `owner.genshai@gmail.com` | `Password@123` | Kiểm thử chống quét nhầm QR khác chi nhánh (`403 STORE_MISMATCH`) |
| **Merchant (Chờ duyệt)** | `owner.huongque@gmail.com` | `Password@123` | Chủ Store #5 (`PENDING_APPROVAL`) phục vụ luồng kiểm duyệt của Admin |
| **Admin** | `admin@antifoodwaste.vn` | `Password@123` | Thống kê toàn nền tảng, phê duyệt Store #5, CRUD danh mục, miễn giảm phạt (`waive`) mở khóa tài khoản |

---

## 9. Chuẩn lập trình, Kiểm thử tự động & GitHub Actions CI

Toàn bộ quy ước kỹ thuật được tài liệu hóa tại [`docs/CODING_CONVENTIONS.md`](docs/CODING_CONVENTIONS.md) và được kiểm chứng tự động bởi **4 jobs GitHub Actions CI** (`.github/workflows/ci.yml`):
1. `backend-lint`: ESLint (`--max-warnings 0`) + Prettier 100%.
2. `frontend-lint-build`: ESLint (`--max-warnings 0`) + Prettier 100% + Frontend Unit Tests (6/6) + Vite Production Build.
3. `backend-mysql-tests`: Backend Unit Tests (24/24) + MySQL 8.0 Dynamic Seed + Full Integration & Coverage Suite (49/49).
4. `docker-compose-smoke`: Build & chạy 4 container Docker Compose v2, chờ `healthy`, seed MySQL 8.0 và chạy Smoke Test 7/7 qua Nginx cổng `80`.

### Lệnh kiểm tra chất lượng & kiểm thử cục bộ

```powershell
# Backend: Lint, Prettier, Unit, Integration & Coverage
cd backend
npm run lint
npm run format:check
npm run test:unit
npm run test:integration
npm run test:coverage
npm run db:seed

# Frontend: Lint, Prettier, Unit Tests & Production Build
cd frontend
npm run lint
npm run format:check
npm run test:unit
npm run build
```

### Tổng hợp kết quả kiểm thử tự động (55/55 Test Cases PASS + 6/6 Production Smoke Checks)
- **Backend Unit Tests (5 suites — 24/24 PASS):** `envValidation`, `haversine`, `qrCrypto`, `timeUtils`, `problemDetails-middlewares`.
- **Frontend Unit Tests (1 suite — 6/6 PASS):** `src/utils/format.test.js` (Clock Skew, biên BR-05 30 phút, định dạng tiền/khoảng cách/đếm ngược, cảnh báo hạn sử dụng).
- **Backend MySQL 8.0 Integration Tests (7 suites — 25/25 PASS):**
  1. `tests/01-auth-discovery.test.js` — Health + `X-Server-Time`, Register, Login (3 vai trò), Refresh Rotation, `/users/me`, RBAC 403 RFC 7807, Haversine Discovery & Product Detail.
  2. `tests/02-concurrency-race-condition.test.js` — Tranh chấp **10 luồng `POST /orders/reserve`** vào 1 suất tồn kho (`1×201`, `9×409 OUT_OF_STOCK`), `Idempotency-Key` replay, chặn đơn `PENDING` thứ 3 theo BR-01 (`422`).
  3. `tests/03-cancellation-recall-br03.test.js` — Ma trận hủy BR-05 & thu hồi khẩn cấp ATVSTP (`CANCELLED_BY_SAFETY`, 0 lỗi khách), bảo toàn BR-03.
  4. `tests/04-qr-checkin-security.test.js` — Chống giả mạo chữ ký HMAC (`401`), chống quét khác chi nhánh (`403`), Check-in 2 bước giữ `PENDING` → chốt `COMPLETED`, đánh giá đơn hàng.
  5. `tests/05-worker-idempotency-admin.test.js` — Worker lũy đẳng (`UNIQUE(order_id)`), khóa 7 ngày ở vi phạm thứ 3 (`403`), Admin `waive` & phê duyệt Store #5.
  6. `tests/06-boundary-negative-validation.test.js` — Kiểm thử biên & dữ liệu âm (BR-01..BR-08, payload lỗi, quyền truy cập trái phép).
  7. `tests/07-monitoring-health-metrics.test.js` — Kiểm thử `/api/v1/health` (độ trễ DB, bộ nhớ, worker), `/api/v1/metrics` (JSON & Prometheus `0.0.4`), và truy vết `X-Request-Id`.
- **Độ phủ mã nguồn Backend (Jest Coverage):** `72.30%` Statements | `52.94%` Branches | `77.74%` Functions | `72.56%` Lines.

---

## 10. Quy trình phân nhánh Gitflow & Lịch sử Pull Requests (GitHub)

Kho mã nguồn áp dụng chuẩn **Gitflow** trên GitHub ([`vanthanhtra77/anti-food-waste-platform`](https://github.com/vanthanhtra77/anti-food-waste-platform)) kết hợp **Conventional Commits**:
- **`main`**: Nhánh phát hành ổn định, gắn nhãn phát hành [`v1.0.0`](https://github.com/vanthanhtra77/anti-food-waste-platform/releases/tag/v1.0.0).
- **`develop`**: Nhánh tích hợp chính nhận toàn bộ Pull Request từ các nhánh tính năng.
- **`feature/*`**: 05 nhánh tính năng độc lập (`feature/auth-infra`, `feature/core-orders-worker`, `feature/merchant-admin-reviews`, `feature/frontend-spa`, `feature/testing-conventions-ci`) được giữ nguyên lịch sử merge commit (`--merge`) và đánh giá kỹ thuật (Code Review) trước khi gộp.

| PR | Nhánh nguồn → đích | Phạm vi chính | Trạng thái |
|---|---|---|---|
| [#1](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/1) | `feature/auth-infra` → `develop` | Dual-JWT, HttpOnly Refresh Rotation & RBAC Profile | **MERGED** |
| [#2](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/2) | `feature/core-orders-worker` → `develop` | Haversine Discovery, Đặt giữ 3 bảng, Hủy BR-05, QR 2 bước & Worker 60s | **MERGED** |
| [#3](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/3) | `feature/merchant-admin-reviews` → `develop` | Kho 4 trạng thái Merchant, Recall BR-04, Slots, Admin & Reviews | **MERGED** |
| [#4](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/4) | `feature/frontend-spa` → `develop` | React 18 + Vite 5 + Tailwind SPA (Customer, POS 2 bước, Admin) | **MERGED** |
| [#5](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/5) | `feature/testing-conventions-ci` → `develop` | 5 bộ Test MySQL 8.0, ESLint v9, Prettier, Conventions & GitHub Actions CI | **MERGED** |
| [#6](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/6) | `develop` → `main` | Phát hành chính thức `v1.0.0` (SEPR Stage 5) | **MERGED** |
| [#7](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/7) | `docs/sync-chapter5-github-evidence` → `main` | Đồng bộ README & bằng chứng Gitflow/CI Chương 5 | **MERGED** |
