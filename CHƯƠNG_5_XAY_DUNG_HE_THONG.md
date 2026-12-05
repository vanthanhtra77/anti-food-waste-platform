# CHƯƠNG 5. XÂY DỰNG HỆ THỐNG

> **Đề tài:** Hệ thống bán và giải cứu thực phẩm cận ngày (Anti-Food Waste Platform — EcoRescue)  
> **Học phần:** Thực hành Chuyên ngành Công nghệ Phần mềm (SEPR)  
> **Sinh viên thực hiện:** Văn Thanh Trà — **MSV:** 4651050286  
> **Giảng viên hướng dẫn:** ThS. Phạm Văn Việt  
> **Kho mã nguồn (GitHub):** https://github.com/vanthanhtra77/anti-food-waste-platform (Release `v1.0.0`)

---

## 5.1. Môi trường phát triển

Hệ thống được xây dựng, vận hành và kiểm thử trực tiếp trên môi trường bản địa (Native Windows + Node.js + MySQL 8.0 InnoDB), đồng thời chuẩn hóa kiểm soát chất lượng mã nguồn bằng ESLint v9, Prettier, EditorConfig và tích hợp liên tục trên GitHub Actions CI (Ubuntu + MySQL 8.0 service container) cùng cấu hình Docker Compose v2 / Nginx Reverse Proxy. Bảng 5.1 tổng hợp các thông số phiên bản phần mềm và công cụ đã được xác minh thực tế.

| STT | Hạng mục | Công nghệ / Công cụ | Phiên bản thực tế | Vai trò trong dự án |
|---|---|---|---|---|
| 1 | Hệ điều hành & Shell | Windows 10/11 (PowerShell) | Windows x64 | Môi trường phát triển và chạy kiểm thử tích hợp bản địa |
| 2 | Môi trường Runtime | Node.js & npm | `v24.15.0` / `npm 11.12.1` | Thực thi Backend API, Expiration Worker và build Frontend (CI dùng Node `22`) |
| 3 | Backend Framework | Express.js (CommonJS) | `4.21.2` (`4.22.3` resolved) | Xây dựng RESTful API chuẩn `/api/v1` và chuỗi Middleware |
| 4 | Hệ quản trị CSDL | MySQL Server (InnoDB) | `8.0.46` | Lưu trữ 8 bảng dữ liệu, ACID transaction, `CHECK` BR-03, `SKIP LOCKED` |
| 5 | Driver CSDL | `mysql2` (Promise Pool) | `3.11.5` (`3.26.0` resolved) | Kết nối CSDL, Prepared Statements chống SQL Injection |
| 6 | Bảo mật & Xác thực | `bcryptjs`, `jsonwebtoken`, `helmet`, `cookie-parser` | `2.4.3` / `9.0.2` / `8.0.0` | Băm mật khẩu Bcrypt (cost 10), Dual JWT & HttpOnly Cookie, HMAC-SHA256 (`crypto`) |
| 7 | Tác vụ nền | `node-cron` | `3.0.3` | Lập lịch Expiration Worker quét đơn quá hạn mỗi 60 giây |
| 8 | Frontend SPA | React + Vite + Tailwind CSS | `18.3.1` / `5.4.11` (`5.4.21`) / `3.4.17` | Xây dựng giao diện 4 phân hệ (Khách hàng, POS Merchant, Admin, Auth) |
| 9 | HTTP Client & QR UI | `axios`, `react-router-dom`, `qrcode.react`, `lucide-react` | `1.7.9` / `6.28.0` / `4.2.0` | Interceptors tự động refresh JWT, đồng bộ Clock Skew, sinh mã QR thật |
| 10 | Kiểm thử tự động | Jest + Supertest | `29.7.0` / `7.0.0` | Kiểm thử tích hợp End-to-End trực tiếp trên MySQL 8.0.46 |
| 11 | Chuẩn mã & Phân tích tĩnh | ESLint v9 (Flat Config), Prettier, EditorConfig | `9.39.5` / `3.10.2` | Kiểm tra chuẩn lập trình (`--max-warnings 0`), định dạng mã thống nhất, tích hợp `eslint-config-prettier` |
| 12 | Quản lý mã nguồn & CI/CD | Git, GitHub, GitHub CLI (`gh`), GitHub Actions | `Git 2.54.0` | Quản lý phiên bản Gitflow, Pull Request + Code Review và chạy CI tự động |

*Bảng 5.1. Môi trường phát triển, công cụ chuẩn hóa mã nguồn và CI/CD đã xác minh.*

---

## 5.2. Cấu trúc mã nguồn

Toàn bộ mã nguồn giai đoạn lập trình được tổ chức tách biệt rõ ràng theo mô hình Monorepo 3 tầng chính (`database/`, `backend/`, `frontend/`), đi kèm bộ cấu hình chuẩn lập trình & quản trị quy trình (`.editorconfig`, `.prettierrc`, `docs/CODING_CONVENTIONS.md`, `.github/`) và cấu hình hạ tầng (`nginx/`, `docker-compose.yml`) tại thư mục `5. lập trình/`:

```text
5. lập trình/
├── .gitignore                                # Loại trừ node_modules/, dist/, .env, coverage/
├── .editorconfig                             # Quy chuẩn editor chung (UTF-8, LF, 2 spaces, trim whitespace)
├── .prettierrc & .prettierignore             # Cấu hình Prettier thống nhất toàn kho mã nguồn
├── .github/
│   ├── pull_request_template.md              # Mẫu Pull Request kèm Checklist BR-01..BR-08 & Code Review
│   └── workflows/
│       └── ci.yml                            # GitHub Actions CI: Lint, Prettier, Vite Build & MySQL 8.0 Tests
├── docs/
│   └── CODING_CONVENTIONS.md                 # Chuẩn đặt tên, kiến trúc 4 lớp, locking order & review checklist
├── README.md                                 # Hướng dẫn cài đặt, CI badge, tài khoản demo, kiểm thử & PR table
├── docker-compose.yml                        # Cấu hình tham chiếu Docker Compose v2 (MySQL, API, Worker, Nginx)
├── nginx/
│   └── nginx.conf                            # Reverse proxy phân tuyến /api/v1 và static SPA
├── database/
│   └── schema.sql                            # DDL 8 bảng InnoDB (FK, UNIQUE, CHECK BR-03) + baseline seed
├── backend/
│   ├── Dockerfile                            # Image Node.js cho Backend & Worker
│   ├── .env.example                          # Mẫu biến môi trường (DB, JWT secrets, QR_HMAC_SECRET)
│   ├── eslint.config.js                      # ESLint v9 Flat Config (CommonJS, Node/Jest, --max-warnings 0)
│   ├── package.json                          # Scripts: start, dev, worker, db:seed, test, lint, format:check
│   ├── src/
│   │   ├── app.js                            # Cấu hình Express, CORS, Helmet, ServerTime, v1Router, ErrorHandler
│   │   ├── server.js                         # Khởi động HTTP Server (cổng 4000) & Expiration Worker
│   │   ├── config/
│   │   │   ├── env.js                        # Nạp và kiểm tra biến môi trường
│   │   │   └── db.js                         # Singleton mysql2/promise Pool + withTransaction (auto-retry deadlock)
│   │   ├── database/
│   │   │   └── seed.js                       # Dynamic Seeder: Bcrypt thật, dịch mốc NOW(), tính qr_token_hash
│   │   ├── middlewares/
│   │   │   ├── serverTimeMiddleware.js       # Đính kèm header X-Server-Time & X-Server-Timestamp
│   │   │   ├── authMiddleware.js             # Xác thực JWT Bearer Access Token
│   │   │   ├── rbacMiddleware.js             # Kiểm tra phân quyền vai trò (CUSTOMER / MERCHANT / ADMIN)
│   │   │   ├── idempotencyMiddleware.js      # Chống trùng lặp request POST qua header Idempotency-Key
│   │   │   └── errorHandler.js               # Chuẩn hóa toàn bộ lỗi về IETF RFC 7807 (application/problem+json)
│   │   ├── utils/
│   │   │   ├── problemDetails.js             # Lớp AppError và factory mã lỗi nghiệp vụ
│   │   │   ├── qrCrypto.js                   # Ký & xác thực HMAC-SHA256 (timingSafeEqual) + SHA-256 hash
│   │   │   ├── haversine.js                  # Bounding Box & biểu thức SQL tính khoảng cách Haversine (km)
│   │   │   └── timeUtils.js                  # Định dạng DATETIME MySQL, ISO-8601 UTC và phép cộng phút
│   │   ├── routes/
│   │   │   └── v1.js                         # Định tuyến tập trung /api/v1/* & /api/v1/health
│   │   ├── modules/                          # 8 module nghiệp vụ theo kiến trúc 4 lớp (routes/controller/service/repo)
│   │   │   ├── auth/                         # Đăng ký, đăng nhập, xoay vòng refresh token, hồ sơ /users/me
│   │   │   ├── discovery/                    # Tìm kiếm thực phẩm gần đây theo GPS & chi tiết sản phẩm
│   │   │   ├── orders/                       # Đặt giữ chỗ khóa 3 bảng, xem vé QR, ma trận hủy đơn BR-05
│   │   │   ├── checkin/                      # Đối soát QR 2 bước (verify-qr -> confirm-handover COD)
│   │   │   ├── merchant/                     # Dashboard POS, quản lý kho 4 trạng thái, Recall ATVSTP, Pickup Slots
│   │   │   ├── admin/                        # Thống kê nền tảng, duyệt cửa hàng, CRUD danh mục, miễn phạt BR-06
│   │   │   ├── categories/                   # Danh sách danh mục công khai (Cache-Control 300s)
│   │   │   └── reviews/                      # Đánh giá đơn hàng COMPLETED (UNIQUE order_id)
│   │   └── worker/
│   │       └── expirationWorker.js           # Cron 60s: FOR UPDATE SKIP LOCKED quét No-Show & hết hạn sản phẩm
│   └── tests/                                # 5 bộ kiểm thử tích hợp Jest + Supertest trên MySQL 8.0 thật
│       ├── helpers/testHelpers.js            # Helper đăng nhập, đăng ký & kiểm chứng bất biến BR-03
│       ├── 01-auth-discovery.test.js
│       ├── 02-concurrency-race-condition.test.js
│       ├── 03-cancellation-recall-br03.test.js
│       ├── 04-qr-checkin-security.test.js
│       └── 05-worker-idempotency-admin.test.js
└── frontend/
    ├── Dockerfile & vite.config.js           # Cấu hình build Vite & proxy /api -> 127.0.0.1:4000
    ├── eslint.config.js                      # ESLint v9 Flat Config (ESM, React 18, React Hooks)
    ├── tailwind.config.js                    # Bảng màu chủ đạo Eco-Green (#1B5E20), Urgent Amber, Crimson
    └── src/
        ├── api/
        │   ├── client.js                     # Axios instance, auto-refresh JWT, cập nhật Server Clock Skew
        │   └── endpoints.js                  # Ánh xạ 100% endpoint snake_case & bộ chuẩn hóa dữ liệu
        ├── context/                          # AuthContext.jsx, ToastContext.jsx (hiển thị RFC 7807 tiếng Việt)
        ├── hooks/useServerClock.js           # Hook đồng hồ đếm ngược đồng bộ theo giờ máy chủ
        ├── utils/format.js                   # Tính Clock Skew, đánh giá phạt hủy muộn BR-05, định dạng VNĐ/kg
        ├── components/                       # Navbar, CountdownBadge, customer/* (4 modals), merchant/* (4 tabs)
        └── pages/                            # AuthPage, DiscoveryPage, MyOrdersPage, MerchantPosPage, AdminPortalPage
```

Bảng 5.2 tóm tắt trách nhiệm của các phân hệ chính trong kiến trúc mã nguồn.

| Phân hệ / Thư mục | Vai trò chính | Quy tắc nghiệp vụ / Chuẩn đảm nhận |
|---|---|---|
| `database/schema.sql` & `seed.js` | Định nghĩa 8 bảng chuẩn hóa InnoDB, ràng buộc khóa ngoại/CHECK và khởi tạo dữ liệu mẫu động | BR-03 (4-state stock), BR-06 (`UNIQUE order_id`) |
| `backend/src/modules/auth` | Xác thực Dual JWT, xoay vòng Refresh Token (chống replay) và hồ sơ thống kê người dùng | RBAC (`CUSTOMER`, `MERCHANT`, `ADMIN`) |
| `backend/src/modules/discovery` | Lọc không gian Bounding Box + Haversine GPS, lọc hạn sử dụng `>= NOW() + 90m` và `cut_off_time` | BR-02, BR-04 |
| `backend/src/modules/orders` | Đặt giữ chỗ nguyên tử 3 bảng khóa bi quan, sinh vé QR, ma trận hủy đơn đa tác nhân | BR-01, BR-02, BR-03, BR-05, BR-06 |
| `backend/src/modules/checkin` | Đối soát vé QR 2 bước, xác thực HMAC-SHA256, chuyển kho `reserved → sold` & ghi nhận `order_saved_kg` | BR-03, BR-07, BR-08 |
| `backend/src/modules/merchant` | Quản trị tồn kho 4 trạng thái, thu hồi khẩn cấp ATVSTP (`RECALLED`), quản lý `pickup_slots` | BR-02, BR-03, BR-04 |
| `backend/src/modules/admin` | Giám sát tác động môi trường toàn sàn, phê duyệt cửa hàng, CRUD danh mục, miễn giảm phạt (`waive`) | BR-06, Quản trị hệ thống |
| `backend/src/worker` | Tiến trình chạy định kỳ 60s thu hồi đơn No-Show và lô hàng quá hạn mà không khóa giao dịch POS | UC-14, BR-03, BR-06 |
| `frontend/src` | Ứng dụng SPA phản hồi thời gian thực: bản đồ/lọc GPS, modal đặt giữ 3 bước, vé QR thật, POS 2 bước & Admin Portal | Đồng bộ Clock Skew, UX chống quét nhầm |
| `docs/CODING_CONVENTIONS.md`, `.github/*`, ESLint/Prettier | Chuẩn hóa quy ước lập trình, mẫu Pull Request, phân tích tĩnh (`--max-warnings 0`) và pipeline CI tự động | Coding Standards, Gitflow, Quality Gates |

*Bảng 5.2. Trách nhiệm các module chính và tầng quản trị chất lượng trong hệ thống.*

---

## 5.3. Xây dựng các chức năng

### 5.3.1. Đặt giữ chỗ nguyên tử với khóa bi quan 3 bảng (`POST /api/v1/orders/reserve`)

Đây là chức năng cốt lõi chịu tải tranh chấp cao nhất (nhiều khách cùng đặt suất thực phẩm cuối cùng). Trong `backend/src/modules/orders/orders.service.js`, hệ thống bọc toàn bộ quy trình vào `withTransaction` và thực hiện khóa hàng bi quan (`SELECT ... FOR UPDATE`) theo **thứ tự chuẩn tắc duy nhất** (`users → pickup_slots → products`) nhằm loại bỏ hoàn toàn cả Race Condition (bán âm kho) lẫn Deadlock. Thời điểm hết hạn vé được tính bất biến theo công thức `MIN(slot_end + 15m, product.expiry_time, store.close_time)`:

```javascript
// Trích backend/src/modules/orders/orders.service.js (dòng 130 - 310)
return withTransaction(async (conn) => {
  const clock = await ordersRepository.getDbClock(conn);
  const dbNow = new Date(clock.db_now);

  // 1. Khóa bản ghi USERS trước (Cấp độ 1) - Kiểm tra trạng thái & chế tài BR-06
  const user = await ordersRepository.lockUserById(conn, customerId);
  if (!user || user.status !== 'ACTIVE') throw forbidden('...', 'ACCOUNT_LOCKED');
  if (user.penalty_until && new Date(user.penalty_until) > dbNow) {
    throw forbidden('Tài khoản đang bị tạm khóa đặt giữ (BR-06).', 'ACCOUNT_LOCKED');
  }

  // 2. Thực thi BR-01: Tối đa 02 đơn PENDING đang hiệu lực
  const activeCount = await ordersRepository.countActivePendingOrders(conn, customerId);
  if (activeCount >= MAX_ACTIVE_PENDING_ORDERS) {
    throw unprocessable('Vượt quá giới hạn 02 đơn PENDING (BR-01).', 'MAX_PENDING_ORDERS_EXCEEDED');
  }

  // 3. Khóa PICKUP_SLOTS (Cấp độ 2) -> Khóa PRODUCTS (Cấp độ 3)
  const slot = await ordersRepository.lockPickupSlotById(conn, pickupSlotId);
  if (Number(slot.current_orders) >= Number(slot.max_orders)) {
    throw conflict('Khung giờ nhận hàng đã đầy.', 'SLOT_FULL');
  }
  const product = await ordersRepository.lockProductById(conn, productId);
  if (Number(product.available_stock) < quantity) {
    throw conflict('Không đủ tồn kho khả dụng.', 'OUT_OF_STOCK');
  }

  // 4. Tính expires_at bất biến & cập nhật tồn kho nguyên tử (BR-03)
  const expiresAtMs = Math.min(
    addMinutes(new Date(slot.slot_end), 15).getTime(),
    new Date(product.expiry_time).getTime(),
    combineDateAndTime(slot.slot_date, store.close_time).getTime()
  );
  await ordersRepository.reserveProductStock(conn, product.id, quantity);
  await ordersRepository.incrementSlotOrders(conn, slot.id);
  // Tạo đơn hàng + ký vé HMAC-SHA256 ngay trong cùng transaction...
});
```

### 5.3.2. Ma trận Hủy đơn đa tác nhân (BR-05) & Thu hồi khẩn cấp ATVSTP (BR-04)

Chức năng hủy đơn (`POST /api/v1/orders/:id/cancel`) áp dụng quy tắc phân nhánh theo vai trò và mốc thời gian máy chủ CSDL (`SELECT NOW()`):
- **Khách hàng hủy trước mốc `slot_end - 30 phút`:** Chuyển trạng thái sang `CANCELLED_BY_CUSTOMER`, hoàn trả `reserved_stock → available_stock`, **0 lỗi phạt**.
- **Khách hàng hủy trong 30 phút cuối (`NOW() > slot_end - 30m`):** Chuyển sang `CANCELLED_LATE`, ghi nhận `+1` lỗi `LATE_CANCEL` qua `INSERT IGNORE` vào `penalty_logs`; nếu đạt ngưỡng 3 lỗi `ACTIVE` trong 30 ngày thì tự động khóa quyền đặt giữ 7 ngày (`BR-06`).
- **Cửa hàng hủy sự cố (`CANCELLED_BY_MERCHANT`):** Không tính lỗi khách hàng và chuyển `reserved_stock → expired_unsold_stock` để không bán lại thực phẩm nghi ngờ chất lượng.
- **Thu hồi khẩn cấp ATVSTP (`PATCH /api/v1/merchant/products/:id/recall`):** Khóa sản phẩm và toàn bộ đơn `PENDING` liên quan, đồng loạt chuyển sang `CANCELLED_BY_SAFETY` (0 lỗi khách), giải phóng sức chứa `pickup_slots`, và dồn toàn bộ `available_stock + reserved_stock` sang `expired_unsold_stock`, đảm bảo phương trình BR-03 luôn đúng tuyệt đối:

```javascript
// Trích backend/src/modules/merchant/merchant.repository.js (dòng 282 - 292)
async function markProductRecalledInTx(conn, productId) {
  await conn.query(
    `UPDATE products
     SET expired_unsold_stock = expired_unsold_stock + available_stock + reserved_stock,
         available_stock = 0,
         reserved_stock = 0,
         status = 'RECALLED'
     WHERE id = ?`,
    [productId]
  );
}
```

### 5.3.3. Đối soát vé QR 2 bước ký số HMAC-SHA256 chống quét nhầm (BR-07, BR-08)

Để ngăn chặn hoàn toàn vé giả mạo, quét chéo giữa các chi nhánh và tình trạng thu ngân quét nhầm làm hoàn tất đơn khi chưa thu tiền mặt COD, luồng check-in được tách thành 2 API độc lập:
1. **Ký & xác thực chữ ký an toàn thời gian hằng (`backend/src/utils/qrCrypto.js`):** Payload `{ oid, oc, sid, nonce }` được mã hóa `base64url` và ký bằng `HMAC-SHA256(QR_HMAC_SECRET)`. Phía máy chủ kiểm chứng bằng `crypto.timingSafeEqual` (chống tấn công Timing Attack) và đối chiếu mã băm SHA-256 với cột `orders.qr_token_hash`.
2. **Bước 1 (`POST /api/v1/merchant/orders/verify-qr`):** Chỉ đọc (Read-only). Kiểm tra chữ ký (`401 INVALID_QR_SIGNATURE`), kiểm tra quyền sở hữu `store_id` (`403 STORE_MISMATCH`), kiểm tra trạng thái `PENDING` (`409 ORDER_ALREADY_PROCESSED`) và khung giờ nhận hàng hợp lệ (`slot_start - 15m <= NOW() <= expires_at`). Trả về số tiền COD cần thu nhưng **giữ nguyên `order_status = 'PENDING'` trong CSDL**.
3. **Bước 2 (`POST /api/v1/merchant/orders/:id/confirm-handover`):** Chỉ thực thi khi thu ngân xác nhận `cod_collected: true`. Trong transaction ACID, khóa `products → orders`, chuyển `PENDING → COMPLETED`, `UNPAID → PAID_AT_STORE`, dịch chuyển tồn kho `reserved_stock → sold_stock` và chốt khối lượng thực phẩm giải cứu `order_saved_kg = quantity * unit_weight_kg`.

### 5.3.4. Expiration Worker tự động & lũy đẳng với `FOR UPDATE SKIP LOCKED` (UC-14)

Trong `backend/src/worker/expirationWorker.js`, hàm `runExpirationCycle()` được lập lịch chạy mỗi 60 giây (và có thể gọi độc lập trong kiểm thử). Mỗi đơn hàng quá hạn (`order_status = 'PENDING' AND expires_at < NOW()`) được xử lý trong một tiểu giao dịch (sub-transaction) riêng biệt dùng `LIMIT 1 FOR UPDATE SKIP LOCKED`, đảm bảo không bao giờ khóa chặn thu ngân đang quét QR tại quầy:

```javascript
// Trích backend/src/worker/expirationWorker.js (dòng 19 - 27 & 95 - 99)
const [orderRows] = await conn.query(
  `SELECT id, order_code, customer_id, store_id, product_id, pickup_slot_id, quantity
   FROM orders
   WHERE order_status = 'PENDING' AND expires_at < NOW()
   ORDER BY expires_at ASC
   LIMIT 1
   FOR UPDATE SKIP LOCKED`
);
// ... Chuyển EXPIRED / VOIDED, hoàn tồn kho BR-03, giải phóng slot ...
// Ghi phạt lũy đẳng nhờ ràng buộc UNIQUE(order_id) trên penalty_logs:
const [penaltyResult] = await conn.query(
  `INSERT IGNORE INTO penalty_logs (order_id, customer_id, violation_type, status)
   VALUES (?, ?, 'NO_SHOW', 'ACTIVE')`,
  [order.id, order.customer_id]
);
```

### 5.3.5. Đồng bộ đồng hồ máy chủ (Server Clock Skew) & Giao diện POS 2 bước trên Frontend

Trên Frontend SPA (`frontend/src/api/client.js`, `frontend/src/utils/format.js`, `frontend/src/hooks/useServerClock.js`), Axios Response Interceptor đọc header `X-Server-Time` từ mọi phản hồi của Backend để tính độ lệch đồng hồ `clockSkewMs = serverMs - Date.now()`. Nhờ đó, mọi bộ đếm ngược hạn sử dụng (`CountdownBadge`), hạn vé QR (`QrTicketModal`) và cảnh báo hủy muộn 30 phút (`CancelOrderModal`) luôn đồng nhất với giờ máy chủ ngay cả khi đồng hồ máy khách bị chỉnh sai.

Tại Cổng Thu ngân POS (`CheckInScannerTab.jsx`), sau Bước 1 quét QR thành công, giao diện hiển thị dải cảnh báo màu hổ phách *"Trạng thái vẫn là PENDING — Chưa hoàn tất (Chống quét nhầm)"*, nổi bật số tiền mặt COD cần thu và chỉ hoàn tất đơn khi thu ngân chủ động nhấn nút Bước 2 *"Xác nhận Đã thu tiền COD & Bàn giao"*.

### 5.3.6. Kết quả chạy kiểm thử tích hợp tự động trên MySQL 8.0.46 & GitHub Actions CI

Toàn bộ các luồng nghiệp vụ trọng yếu đã được kiểm chứng bằng 5 bộ kiểm thử tự động Jest + Supertest (`npm test` -> `jest --runInBand --forceExit`) kết nối trực tiếp tới MySQL 8.0.46 bản địa (`anti_food_waste_db`) và tự động chạy lại trên dịch vụ `mysql:8.0` của GitHub Actions CI. Kết quả thực thi đạt **100% PASS (5/5 suites, 16/16 test cases, 0 lỗi)**, đồng thời ESLint v9 (`0 errors, 0 warnings`), Prettier (`100% formatted`) và bản build sản xuất Frontend Vite (`0 errors`) đều vượt qua hoàn toàn (Bảng 5.3).

| STT | Bộ kiểm thử (Test Suite) | Số Test Cases | Trọng tâm xác minh kỹ thuật | Kết quả |
|---|---|---|---|---|
| 1 | `01-auth-discovery.test.js` | 6 | `/health` + `X-Server-Time`, Register/Login 3 vai trò, Refresh Token Rotation, RBAC 403 RFC 7807, lọc GPS Haversine + bán kính + sắp xếp | **6/6 PASS** |
| 2 | `02-concurrency-race-condition.test.js` | 2 | Bắn đồng thời `Promise.all` **10 request `POST /orders/reserve`** vào 1 suất tồn kho cuối (`1×201`, `9×409 OUT_OF_STOCK`), `Idempotency-Key` replay, chặn đơn thứ 3 BR-01 (`422`) | **2/2 PASS** |
| 3 | `03-cancellation-recall-br03.test.js` | 4 | Ma trận BR-05 (hủy miễn phí 0 lỗi, hủy muộn +1 `LATE_CANCEL`, cửa hàng hủy sang phế phẩm) & Thu hồi khẩn cấp ATVSTP (`CANCELLED_BY_SAFETY`, 0 lỗi khách) + bảo toàn BR-03 | **4/4 PASS** |
| 4 | `04-qr-checkin-security.test.js` | 1 | Chặn chữ ký HMAC giả (`401`), chặn quét khác chi nhánh (`403 STORE_MISMATCH`), Bước 1 giữ `PENDING`, Bước 2 chốt `COMPLETED`/`PAID_AT_STORE`/`order_saved_kg`, chặn quét lại (`409`), Review (`201` / trùng `409`) | **1/1 PASS** |
| 5 | `05-worker-idempotency-admin.test.js` | 3 | Chạy `runExpirationCycle()` **2 lần liên tiếp** chứng minh lũy đẳng (đúng 1 dòng `NO_SHOW`), khóa 7 ngày ở lỗi thứ 3 (`403`), Admin `waive` mở khóa tức thời (`penalty_until = NULL`), duyệt Store #5 | **3/3 PASS** |
| **Tổng** | **5 Test Suites (Real MySQL 8.0.46 & CI)** | **16** | **Bao phủ toàn diện BR-01 .. BR-08 & UC-01 .. UC-15** | **16/16 PASS (100%)** |

*Bảng 5.3. Tổng hợp kết quả kiểm thử tự động trên MySQL 8.0.46 và GitHub Actions CI.*

---

## 5.4. Áp dụng Design Pattern hoặc kiến trúc phần mềm

Trong quá trình hiện thực, hệ thống áp dụng nhất quán các mẫu thiết kế (Design Patterns) và phong cách kiến trúc phần mềm chuẩn công nghiệp nhằm đảm bảo khả năng bảo trì, kiểm thử và mở rộng (Bảng 5.4).

| STT | Kiến trúc / Design Pattern | Vị trí áp dụng cụ thể trong mã nguồn | Mục đích sử dụng | Lợi ích mang lại |
|---|---|---|---|---|
| 1 | **Layered Architecture** (Kiến trúc phân lớp 4 tầng) | `backend/src/modules/*/` (`*.routes.js` → `*.controller.js` → `*.service.js` → `*.repository.js`) | Tách biệt rõ tầng định tuyến HTTP, xử lý request/response, logic nghiệp vụ và truy vấn SQL | Giảm sự phụ thuộc chéo, dễ viết kiểm thử tích hợp và nâng cấp từng tầng độc lập |
| 2 | **Repository Pattern** | `orders.repository.js`, `discovery.repository.js`, `checkin.repository.js`, `merchant.repository.js`, `admin.repository.js` | Cô lập toàn bộ câu lệnh SQL, Prepared Statements và khóa `FOR UPDATE` khỏi tầng Service | Logic nghiệp vụ trong Service sạch, dễ đọc; thống nhất cách truyền kết nối giao dịch `conn` |
| 3 | **Extended MVC / SPA Architecture** | `frontend/src/pages/*` (View), `context/` & `hooks/` (State/Controller), `api/endpoints.js` (Data Model) | Tổ chức luồng dữ liệu một chiều giữa giao diện React, trạng thái phiên và REST API | Tái sử dụng component (`CountdownBadge`, các Modal) và đồng bộ trạng thái xuyên suốt 4 phân hệ |
| 4 | **Singleton Pattern** | `backend/src/config/db.js` (`mysql2/promise` Pool, `connectionLimit: 20`) | Dùng chung duy nhất một hồ kết nối (Connection Pool) trong suốt vòng đời ứng dụng | Tối ưu tài nguyên kết nối MySQL, tránh rò rỉ socket khi chịu tải đồng thời |
| 5 | **Strategy Pattern** (Phân nhánh chiến lược hủy đơn) | `backend/src/modules/orders/orders.service.js` (`cancelOrder` theo Ma trận BR-05) | Tách biệt quy tắc xử lý hủy đơn theo tác nhân (`CUSTOMER` đúng hạn, `CUSTOMER` hủy muộn, `MERCHANT`) và đích hoàn tồn kho | Dễ mở rộng thêm chính sách hủy hoặc điều chỉnh mốc thời gian miễn phí 30 phút mà không phá vỡ luồng chung |
| 6 | **Chain of Responsibility** (Middleware Pipeline) | `backend/src/app.js` & `backend/src/middlewares/*` (`serverTime` → `auth` → `rbac` → `idempotency` → `errorHandler`) | Xử lý tuần tự các mối quan tâm cắt ngang (cross-cutting concerns) trước và sau Controller | Tập trung hóa bảo mật JWT, phân quyền RBAC và chuẩn hóa lỗi RFC 7807 tại một điểm duy nhất |
| 7 | **Idempotency Pattern** | `idempotencyMiddleware.js` (`Idempotency-Key` cache) & `penalty_logs` (`UNIQUE(order_id)` + `INSERT IGNORE`) | Đảm bảo yêu cầu gửi lặp do mạng chập chờn hoặc worker chạy lại không gây tác dụng phụ kép | Loại bỏ rủi ro trừ kho hai lần khi đặt giữ và loại bỏ rủi ro ghi phạt trùng lặp No-Show |

*Bảng 5.4. Các kiến trúc phần mềm và Design Pattern được áp dụng trong mã nguồn.*

---

## 5.5. Quản lý mã nguồn

### 5.5.1. Kho lưu trữ GitHub chính thức & Mô hình phân nhánh Gitflow

Toàn bộ mã nguồn dự án được quản lý tập trung trên nền tảng GitHub với đầy đủ lịch sử nhánh, Pull Request, đánh giá mã nguồn (Code Review), nhãn phát hành (Release Tag) và pipeline kiểm thử tự động CI:

- **Kho lưu trữ GitHub chính thức:** https://github.com/vanthanhtra77/anti-food-waste-platform
- **Nhãn phát hành chính thức (Release Tag):** `v1.0.0` (https://github.com/vanthanhtra77/anti-food-waste-platform/releases/tag/v1.0.0)
- **Chiến lược phân nhánh Gitflow** (kết hợp chuẩn **Conventional Commits** `<type>(<scope>): <summary>`):
  - `main`: Nhánh phát hành ổn định, chỉ nhận mã nguồn đã qua rà soát và kiểm thử tự động thông qua Pull Request từ `develop` (hoặc nhánh tài liệu `docs/*`).
  - `develop`: Nhánh tích hợp chính nhận toàn bộ các nhánh tính năng qua Pull Request kèm merge commit (`--merge`) để bảo toàn cấu trúc đồ thị nhánh.
  - `feature/*`: 05 nhánh tính năng độc lập theo từng phân hệ nghiệp vụ (`feature/auth-infra`, `feature/core-orders-worker`, `feature/merchant-admin-reviews`, `feature/frontend-spa`, `feature/testing-conventions-ci`).
  - `docs/*`: Nhánh cập nhật tài liệu, báo cáo Chương 5 và đồng bộ minh chứng GitHub/CI (`docs/sync-chapter5-github-evidence`).

### 5.5.2. Chuẩn lập trình, Quy trình Code Review & GitHub Actions CI

Nhằm đảm bảo chất lượng mã nguồn nhất quán xuyên suốt Backend và Frontend, dự án thiết lập bộ công cụ kiểm soát tự động gồm:
1. **Quy ước lập trình & định dạng tự động:** Tài liệu `docs/CODING_CONVENTIONS.md`, `.editorconfig` (UTF-8, LF, 2 spaces), `.prettierrc`, `.prettierignore`, và cấu hình **ESLint v9 Flat Config** (`backend/eslint.config.js`, `frontend/eslint.config.js`) với `eslint-config-prettier` và cờ nghiêm ngặt `--max-warnings 0`.
2. **Mẫu Pull Request & Vệ sinh kho mã nguồn:** `.github/pull_request_template.md` chuẩn hóa mô tả thay đổi, ánh xạ quy tắc `BR-01 .. BR-08` và Checklist Code Review; `.gitignore` loại trừ tuyệt đối `.env`, `node_modules/`, `dist/`, `coverage/` và không lưu token bí mật trong `.git/config`.
3. **Tích hợp liên tục GitHub Actions (`.github/workflows/ci.yml`):** Tự động kích hoạt trên mọi sự kiện `push` và `pull_request` tới `main` và `develop` với 03 job độc lập:
   - `Backend Lint & Format`: Chạy `npm ci`, `npm run lint` (`0 errors, 0 warnings`) và `npm run format:check`.
   - `Frontend Lint, Format & Build`: Chạy `npm ci`, `npm run lint`, `npm run format:check` và `npm run build` (Vite production bundle).
   - `Backend Integration Tests (MySQL 8.0)`: Khởi chạy service container `mysql:8.0`, thực thi `npm run db:seed` và chạy trọn bộ 5 test suite Jest + Supertest (`16/16 PASS`).

### 5.5.3. Lịch sử Pull Requests & Kết quả Code Review thực tế trên GitHub

Mỗi phân hệ chức năng được mở thành một Pull Request riêng biệt trên GitHub, thực hiện rà soát kỹ thuật (Technical Code Review) bám sát các bất biến nghiệp vụ `BR-01 .. BR-08` trước khi gộp bằng merge commit (Bảng 5.5).

| PR | Nhánh nguồn → đích | Phạm vi triển khai chính | Điểm kiểm duyệt kỹ thuật (Code Review) đã xác minh | Trạng thái |
|---|---|---|---|---|
| **#1** | `feature/auth-infra` → `develop` | Dual-JWT Auth, HttpOnly Refresh Rotation & RBAC `/users/me` | Bcrypt cost 10 (`BCRYPT_ROUNDS = 10`), xoay vòng & thu hồi JTI chống replay (`revokedRefreshJtis`), `crypto.timingSafeEqual` trong `qrCrypto.js`, chuẩn lỗi RFC 7807 (`errorHandler.js`) | **MERGED** |
| **#2** | `feature/core-orders-worker` → `develop` | Haversine Discovery, Đặt giữ khóa 3 bảng, Hủy BR-05, QR 2 bước & Worker 60s | Thứ tự khóa chuẩn tắc `users → pickup_slots → products` chống Deadlock, bảo toàn tồn kho 4 trạng thái BR-03, `verify-qr` chỉ đọc giữ `PENDING`, `FOR UPDATE SKIP LOCKED` + `UNIQUE(order_id)` | **MERGED** |
| **#3** | `feature/merchant-admin-reviews` → `develop` | Kho 4 trạng thái Merchant, Recall ATVSTP BR-04, Pickup Slots, Admin & Reviews | Thu hồi ATVSTP chuyển đồng loạt `CANCELLED_BY_SAFETY` (0 lỗi khách) & dồn kho vào `expired_unsold_stock`, Admin `waive` mở khóa nguyên tử BR-06, cách ly phân quyền RBAC | **MERGED** |
| **#4** | `feature/frontend-spa` → `develop` | React 18 + Vite 5 + Tailwind SPA (Customer, POS 2 bước, Admin Portal) | Đồng bộ `X-Server-Time` Clock Skew qua Axios interceptor & `useServerClock`, sinh `Idempotency-Key` khi đặt giữ, giao diện cảnh báo Bước 1 POS chống quét nhầm, tự động refresh JWT | **MERGED** |
| **#5** | `feature/testing-conventions-ci` → `develop` | 5 bộ Test MySQL 8.0, ESLint v9, Prettier, Coding Conventions, PR Template & CI | Kiểm chứng 10 luồng đồng thời vào 1 suất cuối (`1×201`, `9×409`), 16/16 test PASS, ESLint 0 lỗi/0 cảnh báo, Prettier 100%, pipeline `.github/workflows/ci.yml` chạy xanh 3/3 job | **MERGED** |
| **#6** | `develop` → `main` | Phát hành chính thức `v1.0.0` (SEPR Giai đoạn 5) | Tổng rà soát tính toàn vẹn 5 PR tính năng (#1–#5), kiểm chứng toàn bộ quality gates (Lint, Format, Build, 16/16 MySQL Tests, CI) và gắn nhãn phát hành `v1.0.0` | **MERGED** |

*Bảng 5.5. Tổng hợp Pull Requests #1–#6 và kết quả Code Review thực tế tại `https://github.com/vanthanhtra77/anti-food-waste-platform/pulls`.*

### 5.5.4. Đồ thị lịch sử Git thực tế & Tổng hợp kết quả xác minh chất lượng

Hình trích xuất trực tiếp từ lệnh `git log --graph --oneline --decorate --all` thể hiện rõ kiến trúc đồ thị Gitflow với đầy đủ 5 nhánh `feature/*` được gộp tuần tự vào `develop` và phát hành sang `main` tại tag `v1.0.0`:

```text
*   c434b70 (HEAD -> main, tag: v1.0.0, origin/main) Merge pull request #6 from vanthanhtra77/develop
|\
| *   e7b1a5a (origin/develop, develop) Merge pull request #5 from vanthanhtra77/feature/testing-conventions-ci
| |\
| | * df7061f (origin/feature/testing-conventions-ci, feature/testing-conventions-ci) chore(conventions): add ESLint v9, Prettier, EditorConfig, Coding Conventions, PR template and GitHub Actions CI
| | * 8eb20dc docs(report): add SEPR Chapter 5 implementation report (Markdown and DOCX)
| | * cde85b9 docs(readme): add architecture overview, local MySQL setup, demo accounts, and test guide
| | * c32b5ae test(integration): add 5 real MySQL 8.0 Jest + Supertest suites (concurrency, BR-03/05/06, QR security, worker idempotency)
| |/
| *   fefcb3f Merge pull request #4 from vanthanhtra77/feature/frontend-spa
| |\
| | * 57cbf82 (origin/feature/frontend-spa, feature/frontend-spa) feat(frontend): build React + Vite + Tailwind SPA with server-clock sync, QR ticket, POS 2-step scanner, and Admin portal
| |/
| *   90a5b3b Merge pull request #3 from vanthanhtra77/feature/merchant-admin-reviews
| |\
| | * b5b14cc (origin/feature/merchant-admin-reviews, feature/merchant-admin-reviews) feat(mgmt): add merchant 4-state inventory, safety recall, pickup slots, admin governance, and reviews
| |/
| *   a6e29c5 Merge pull request #2 from vanthanhtra77/feature/core-orders-worker
| |\
| | * 03871a6 (origin/feature/core-orders-worker, feature/core-orders-worker) feat(core): add Haversine discovery, atomic 3-table locking orders, 2-step QR check-in, and SKIP LOCKED worker
| |/
| * ee3b716 Merge pull request #1 from vanthanhtra77/feature/auth-infra
|/|
| * 274f8d1 (origin/feature/auth-infra, feature/auth-infra) feat(auth): implement dual-JWT auth, HttpOnly refresh rotation, and RBAC user profile
|/
* d48e7c4 chore(infra): initialize project scaffold, MySQL 8.0 schema, and server foundation
```

**Tổng hợp kết quả xác minh chất lượng (Quality Gates):**
- **ESLint v9 (`backend/` & `frontend/`):** `0 errors, 0 warnings` (`--max-warnings 0`).
- **Prettier (`npm run format:check`):** `100%` tệp nguồn tuân thủ chuẩn định dạng.
- **Kiểm thử tích hợp MySQL 8.0.46 (`npm test`):** `5/5 suites`, **`16/16 test cases PASS (100%)`**.
- **Đóng gói Frontend Production (`npm run build`):** Thành công với **0 lỗi** (Vite 5.4).
- **GitHub Actions CI (`.github/workflows/ci.yml`):** **3/3 jobs GREEN** (`Backend Lint & Format`, `Frontend Lint, Format & Build`, `Backend Integration Tests (MySQL 8.0)` — xác minh trên PR #5, `develop`, PR #6 và nhánh `main`).

---

## 5.6. Các vấn đề kỹ thuật và cách giải quyết

Trong quá trình hiện thực hệ thống giải cứu thực phẩm cận ngày có tính nhạy cảm cao về thời gian thực, tồn kho và an toàn thực phẩm, 06 vấn đề kỹ thuật trọng yếu đã được xác định và xử lý triệt để (Bảng 5.6).

| STT | Vấn đề kỹ thuật gặp phải | Nguyên nhân & Rủi ro | Giải pháp kỹ thuật đã triển khai | Kết quả kiểm chứng |
|---|---|---|---|---|
| 1 | **Tranh chấp tồn kho (Race Condition / Overselling) & Deadlock** khi nhiều người săn cùng lúc suất cuối cùng | Đọc `available_stock` không khóa rồi mới `UPDATE` dẫn đến bán vượt tồn kho; khóa nhiều bảng không nhất quán thứ tự dễ phát sinh Deadlock (`errno 1213`) | Áp dụng khóa bi quan `SELECT ... FOR UPDATE` theo **thứ tự chuẩn tắc** `users → pickup_slots → products → orders` trong transaction ACID InnoDB + tự động thử lại tối đa 3 lần khi gặp `ER_LOCK_DEADLOCK` trong `db.js` | Kiểm thử `Promise.all` 10 khách đặt cùng 1 suất cuối: đúng **1× 201 Created** và **9× 409 `OUT_OF_STOCK`**, không có Deadlock hay âm kho |
| 2 | **Đứt gãy kiểm kê tồn kho & rủi ro thực phẩm hỏng (BR-03, BR-04)** | Nếu cộng lại tồn kho sau thu hồi ATVSTP hoặc hủy do cửa hàng, thực phẩm mất an toàn có thể bị bán lại; tính sai dẫn đến thất thoát số liệu | Tách tồn kho thành 4 cột bất biến kèm ràng buộc `CHECK (initial = available + reserved + sold + expired_unsold)` ở MySQL 8.0; API `/recall` chuyển đồng loạt sang `RECALLED` và `CANCELLED_BY_SAFETY` (0 lỗi khách) | Phương trình BR-03 được khẳng định bằng assertion trực tiếp trên DB sau mọi thao tác đặt, hủy, check-in, thu hồi và hết hạn |
| 3 | **Sai lệch đồng hồ thiết bị khách (Server Clock Skew)** | Đồng hồ máy tính/điện thoại người dùng chạy nhanh hoặc chậm hơn máy chủ gây sai đếm ngược hạn sử dụng và sai cảnh báo mốc hủy muộn 30 phút | Middleware `serverTimeMiddleware` gắn header `X-Server-Time` (ISO UTC) vào mọi response; Frontend tính `clockSkewMs = serverMs - Date.now()` và cung cấp qua hook `useServerClock` | Đồng hồ hiển thị trên Navbar, `CountdownBadge`, `QrTicketModal` và `CancelOrderModal` luôn đồng bộ tuyệt đối với giờ máy chủ |
| 4 | **Giả mạo mã QR, quét chéo chi nhánh & lỗi quét nhầm POS (BR-07, BR-08)** | Nếu QR chỉ chứa `order_id` thuần, kẻ gian dễ sửa mã; nếu quét 1 bước chốt đơn ngay, thu ngân dễ bấm nhầm trước khi nhận tiền mặt COD | Ký vé bằng **HMAC-SHA256** (`qrCrypto.js`) đối chiếu bằng `timingSafeEqual` + kiểm tra `qr_token_hash` và `store_id`; tách quy trình thành **2 bước** (Bước 1 `verify-qr` chỉ đọc và giữ nguyên `PENDING`, Bước 2 `confirm-handover` yêu cầu `cod_collected: true`) | Suite 04 xác minh chặn vé giả (`401`), chặn Store #2 quét vé Store #1 (`403`), DB giữ nguyên `PENDING` sau Bước 1 và chặn quét lặp (`409`) |
| 5 | **Rủi ro ghi phạt trùng & nghẽn khóa ở Background Worker (UC-14)** | Worker chạy định kỳ mỗi 60s có thể chồng chéo chu kỳ hoặc đụng độ giao dịch thu ngân đang quét QR tại quầy, gây khóa chờ hoặc cộng 2 lần lỗi No-Show cho 1 đơn | Sử dụng `SELECT ... FOR UPDATE SKIP LOCKED` xử lý từng đơn trong sub-transaction độc lập, kết hợp cờ `isRunning` chống chồng chéo và `INSERT IGNORE` trên ràng buộc `UNIQUE(order_id)` của bảng `penalty_logs` | Chạy `runExpirationCycle()` **2 lần liên tiếp** trong Suite 05: chỉ ghi nhận duy nhất **1 dòng `NO_SHOW`**, không gây trùng phạt hay hoàn kho kép |
| 6 | **Dữ liệu mẫu tĩnh lỗi thời & Bcrypt placeholder không đăng nhập được** | Script SQL tĩnh có mốc ngày cố định dễ bị hết hạn ngay khi chấm điểm; chuỗi hash giả trong SQL không khớp hàm `bcrypt.compare` thực tế | Xây dựng Dynamic Seeder `backend/src/database/seed.js` tự động băm thật mật khẩu `Password@123` (Bcrypt cost 10), dịch chuyển động `expiry_time`, `pickup_slots`, `orders` quanh `NOW()` và tái sinh `qr_token_hash` HMAC-SHA256 thật | Chạy `npm run db:seed` tại bất kỳ thời điểm nào đều tạo ngay môi trường demo sống động với đầy đủ đơn quét QR được ngay và tài khoản khóa BR-06 |

*Bảng 5.6. Tổng hợp các vấn đề kỹ thuật trọng yếu và giải pháp xử lý trong hệ thống.*
