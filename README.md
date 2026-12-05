# EcoRescue — Hệ thống Bán và Giải cứu Thực phẩm Cận ngày (Anti-Food Waste Platform)

[![CI](https://github.com/vanthanhtra77/anti-food-waste-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/vanthanhtra77/anti-food-waste-platform/actions/workflows/ci.yml)

> **Kho mã nguồn chính thức (GitHub):** https://github.com/vanthanhtra77/anti-food-waste-platform  
> **Phiên bản phát hành (Release Tag):** [`v1.0.0`](https://github.com/vanthanhtra77/anti-food-waste-platform/releases/tag/v1.0.0)  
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

---

## 2. Kiến trúc hệ thống

```text
5. lập trình/
├── .editorconfig                  # Quy chuẩn định dạng tệp thống nhất (UTF-8, LF, 2 spaces)
├── .prettierrc & .prettierignore  # Cấu hình định dạng mã nguồn Prettier toàn dự án
├── .github/
│   ├── pull_request_template.md   # Mẫu Pull Request chuẩn kèm Checklist BR-01..BR-08
│   └── workflows/ci.yml           # GitHub Actions CI (Lint, Prettier, Vite Build, MySQL 8.0 Jest)
├── docs/
│   └── CODING_CONVENTIONS.md      # Chuẩn đặt tên, kiến trúc phân lớp, locking order & review checklist
├── database/
│   └── schema.sql                 # DDL 8 bảng InnoDB (FK, UNIQUE, CHECK BR-03) + baseline seed
├── backend/
│   ├── eslint.config.js           # ESLint v9 flat config (CommonJS, Node/Jest, --max-warnings 0)
│   ├── src/
│   │   ├── config/                # env.js, Singleton mysql2/promise pool (db.js)
│   │   ├── database/              # seed.js (Bcrypt thực + mốc thời gian động theo NOW())
│   │   ├── middlewares/           # auth, rbac, serverTime, idempotency, RFC 7807 errorHandler
│   │   ├── modules/               # Layered: routes -> controller -> service -> repository
│   │   │   ├── auth/              # Dual JWT (Access 15m + HttpOnly Refresh 7d Rotation)
│   │   │   ├── discovery/         # Haversine GPS nearby search & product detail
│   │   │   ├── orders/            # 3-table pessimistic lock reserve, ticket, BR-05 cancel
│   │   │   ├── checkin/           # 2-step HMAC-SHA256 QR verify & COD handover
│   │   │   ├── merchant/          # POS dashboard, 4-state inventory, recall, pickup slots
│   │   │   ├── admin/             # Platform analytics, store approval, categories, waive
│   │   │   ├── categories/        # Public active categories
│   │   │   └── reviews/           # Verified COMPLETED-order reviews
│   │   ├── routes/v1.js           # Central /api/v1 router
│   │   ├── utils/                 # problemDetails, qrCrypto, haversine, timeUtils
│   │   └── worker/                # expirationWorker.js (SKIP LOCKED 60s cron)
│   └── tests/                     # 5 bộ Jest + Supertest chạy trực tiếp trên MySQL 8.0
├── frontend/
│   ├── eslint.config.js           # ESLint v9 flat config (ESM, React 18, React Hooks)
│   └── src/                       # React 18 + Vite 5 + Tailwind CSS 3 SPA (4 phân hệ)
├── nginx/nginx.conf               # Reverse proxy cấu hình triển khai Docker
└── docker-compose.yml             # Cấu hình Docker Compose v2 (tham chiếu triển khai)
```

---

## 3. Yêu cầu môi trường (Prerequisites)

- **Node.js:** `v20+` (đã kiểm chứng trên `v24.15.0` & `npm 11.12.1`; CI chạy trên Node `22`)
- **MySQL Server:** `8.0+` (đã kiểm chứng trên `MySQL 8.0.46 InnoDB`, cổng `3306`)
- **Git:** `2.40+` (đã kiểm chứng trên `Git 2.54.0`)

---

## 4. Hướng dẫn cài đặt & chạy cục bộ (Local Development)

### Bước 1: Chuẩn bị cấu hình Backend (`.env`)
```powershell
cd "backend"
Copy-Item .env.example .env
# Kiểm tra DB_HOST=127.0.0.1, DB_PORT=3306, DB_USER=root, DB_PASSWORD=tra123, DB_NAME=anti_food_waste_db
```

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
# Hoặc chạy production: npm start
# Kiểm tra nhanh: http://127.0.0.1:4000/api/v1/health
```
> *Lưu ý:* Expiration Worker có thể chạy tích hợp trong Backend (khi `WORKER_ENABLED=true`) hoặc chạy tiến trình độc lập qua `npm run worker`.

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

## 5. Tài khoản Demo Chấm điểm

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

## 6. Chuẩn lập trình & Công cụ kiểm soát chất lượng (Coding Conventions & CI)

Toàn bộ quy ước kỹ thuật được tài liệu hóa tại [`docs/CODING_CONVENTIONS.md`](docs/CODING_CONVENTIONS.md) và tự động kiểm chứng qua bộ công cụ tĩnh cùng pipeline GitHub Actions (`.github/workflows/ci.yml`):

- **`.editorconfig`**: Chuẩn hóa UTF-8, `LF`, thụt lề 2 dấu cách, cắt khoảng trắng dư cuối dòng.
- **`.prettierrc`**: `singleQuote: true`, `semi: true`, `tabWidth: 2`, `trailingComma: "es5"`, `printWidth: 100`, `endOfLine: "lf"`.
- **ESLint v9 Flat Config** (`backend/eslint.config.js`, `frontend/eslint.config.js`): Kiểm soát chặt quy tắc `eqeqeq`, `no-var`, `prefer-const`, React 18 & React Hooks kết hợp `eslint-config-prettier` với ngưỡng **`--max-warnings 0`**.
- **Mẫu Pull Request** (`.github/pull_request_template.md`): Chuẩn hóa mô tả thay đổi, ánh xạ quy tắc nghiệp vụ `BR-01 .. BR-08` và danh sách kiểm tra Code Review.

### Lệnh kiểm tra chất lượng cục bộ

```powershell
# Backend (ESLint 0 errors / 0 warnings + Prettier 100%)
cd backend
npm run lint
npm run format:check

# Frontend (ESLint 0 errors / 0 warnings + Prettier 100% + Vite build)
cd frontend
npm run lint
npm run format:check
npm run build
```

---

## 7. Chạy bộ kiểm thử tự động (Automated Integration Tests)

Bộ kiểm thử Jest + Supertest chạy **trực tiếp trên MySQL 8.0 thật** (`anti_food_waste_db`), đồng thời được chạy tự động trong job `Backend Integration Tests (MySQL 8.0)` trên GitHub Actions CI:

```powershell
cd "backend"
npm test
# Sau khi kiểm thử xong, có thể seed lại dữ liệu demo sạch:
npm run db:seed
```

5 bộ kiểm thử (**16/16 test cases PASS**) bao phủ toàn diện:
1. `tests/01-auth-discovery.test.js` — Health + `X-Server-Time`, Register, Login (3 vai trò), Refresh Rotation, `/users/me`, RBAC 403 RFC 7807, Haversine Discovery & Product Detail.
2. `tests/02-concurrency-race-condition.test.js` — Bắn đồng thời **10 request `POST /orders/reserve`** vào 1 suất tồn kho cuối cùng (`1x 201 Created`, `9x 409 OUT_OF_STOCK`), `Idempotency-Key` replay, và chặn đơn `PENDING` thứ 3 theo BR-01 (`422`).
3. `tests/03-cancellation-recall-br03.test.js` — Ma trận hủy BR-05 (miễn phí, hủy muộn +1 lỗi, cửa hàng hủy) & thu hồi khẩn cấp ATVSTP (`CANCELLED_BY_SAFETY`, 0 lỗi khách), bảo toàn BR-03 sau mỗi bước.
4. `tests/04-qr-checkin-security.test.js` — Chống giả mạo chữ ký HMAC (`401`), chống quét khác chi nhánh (`403`), Bước 1 giữ `PENDING`, Bước 2 chốt `COMPLETED` + `PAID_AT_STORE` + `order_saved_kg`, chặn quét lại (`409`), đánh giá đơn hàng (`201` / trùng `409`).
5. `tests/05-worker-idempotency-admin.test.js` — Chạy `runExpirationCycle()` 2 lần liên tiếp chứng minh tính lũy đẳng (`UNIQUE(order_id)`), khóa 7 ngày ở vi phạm thứ 3 (`403`), Admin `waive` mở khóa tức thời, và phê duyệt Store #5.

---

## 8. Quy trình phân nhánh Gitflow & Lịch sử Pull Requests (GitHub)

Kho mã nguồn áp dụng chuẩn **Gitflow** trên GitHub ([`vanthanhtra77/anti-food-waste-platform`](https://github.com/vanthanhtra77/anti-food-waste-platform)) kết hợp **Conventional Commits**:
- **`main`**: Nhánh phát hành ổn định, gắn nhãn phát hành [`v1.0.0`](https://github.com/vanthanhtra77/anti-food-waste-platform/releases/tag/v1.0.0).
- **`develop`**: Nhánh tích hợp chính nhận toàn bộ Pull Request từ các nhánh tính năng.
- **`feature/*`**: 05 nhánh tính năng độc lập (`feature/auth-infra`, `feature/core-orders-worker`, `feature/merchant-admin-reviews`, `feature/frontend-spa`, `feature/testing-conventions-ci`) được giữ nguyên lịch sử merge commit (`--merge`) và đánh giá kỹ thuật (Code Review) trước khi gộp.
- **`docs/*`**: Nhánh đồng bộ tài liệu báo cáo và bằng chứng kiểm chứng CI/Gitflow.

### Tổng hợp Pull Requests & Code Review trên GitHub

| PR | Nhánh nguồn → đích | Phạm vi chính | Điểm nhấn Code Review đã xác minh | Trạng thái |
|---|---|---|---|---|
| [#1](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/1) | `feature/auth-infra` → `develop` | Dual-JWT, HttpOnly Refresh Rotation & RBAC Profile | Bcrypt cost 10, xoay vòng & thu hồi JTI refresh token, `crypto.timingSafeEqual` trong `qrCrypto.js`, chuẩn lỗi RFC 7807 | **MERGED** |
| [#2](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/2) | `feature/core-orders-worker` → `develop` | Haversine Discovery, Đặt giữ 3 bảng, Hủy BR-05, QR 2 bước & Worker 60s | Thứ tự khóa chuẩn tắc `users → pickup_slots → products`, bảo toàn tồn kho 4 trạng thái BR-03, `verify-qr` chỉ đọc, `SKIP LOCKED` + `UNIQUE(order_id)` | **MERGED** |
| [#3](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/3) | `feature/merchant-admin-reviews` → `develop` | Kho 4 trạng thái Merchant, Recall BR-04, Slots, Admin & Reviews | Thu hồi ATVSTP `CANCELLED_BY_SAFETY` (0 lỗi khách, dồn kho sang `expired_unsold_stock`), Admin `waive` mở khóa nguyên tử BR-06, tách biệt RBAC | **MERGED** |
| [#4](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/4) | `feature/frontend-spa` → `develop` | React 18 + Vite 5 + Tailwind SPA (Customer, POS 2 bước, Admin) | Đồng bộ `X-Server-Time` Clock Skew, gắn `Idempotency-Key` khi đặt giữ, UX cảnh báo bước 1 POS chống quét nhầm, tự động refresh JWT | **MERGED** |
| [#5](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/5) | `feature/testing-conventions-ci` → `develop` | 5 bộ Test MySQL 8.0, ESLint v9, Prettier, Conventions & GitHub Actions CI | Kiểm chứng tranh chấp 10 luồng (`1×201`, `9×409`), ESLint 0 lỗi/0 cảnh báo, Prettier 100%, 3 job CI chạy xanh trên Ubuntu + MySQL 8.0 | **MERGED** |
| [#6](https://github.com/vanthanhtra77/anti-food-waste-platform/pull/6) | `develop` → `main` | Phát hành chính thức `v1.0.0` (SEPR Stage 5) | Tổng rà soát toàn bộ PR #1–#5, xác minh chất lượng toàn hệ thống & tạo release tag [`v1.0.0`](https://github.com/vanthanhtra77/anti-food-waste-platform/releases/tag/v1.0.0) | **MERGED** |

---

## 9. Tham chiếu triển khai Docker Compose v2

Dự án đi kèm sẵn `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` và `nginx/nginx.conf` cho môi trường có Docker Desktop / Docker Engine:

```bash
docker compose up -d --build
```
- Frontend & Reverse Proxy (Nginx): `http://localhost:80`
- Backend API: `http://localhost:4000/api/v1`
- MySQL 8.0: cổng `3306`
