# EcoRescue — Hệ thống Bán và Giải cứu Thực phẩm Cận ngày

- **Học phần:** Thực hành Chuyên ngành Công nghệ Phần mềm (SEPR)
- **Sinh viên thực hiện:** Văn Thanh Trà (MSV: `4651050286`)
- **Giảng viên hướng dẫn:** ThS. Phạm Văn Việt

---

## 1. Giới thiệu dự án

Nhiều tiệm bánh, siêu thị mini và cửa hàng thực phẩm thường có các sản phẩm sắp đến hạn sử dụng nhưng vẫn còn chất lượng tốt; nếu không bán kịp trong ngày sẽ phải bỏ đi gây lãng phí.

**EcoRescue** là ứng dụng web kết nối các cửa hàng này với người tiêu dùng ở gần. Cửa hàng có thể đăng bán thực phẩm cận hạn với mức giá ưu đãi (giảm 50%–70%), còn khách hàng có thể tìm kiếm món ăn gần mình, đặt giữ chỗ trước trên web, sau đó đến trực tiếp cửa hàng xuất trình mã QR và thanh toán tiền mặt khi nhận hàng.

---

## 2. Các chức năng chính

### Khách hàng
- Đăng ký, đăng nhập và quản lý thông tin tài khoản.
- Tìm kiếm thực phẩm cận hạn theo khoảng cách gần vị trí hiện tại, lọc theo danh mục và sắp xếp theo giá.
- Đặt giữ chỗ thực phẩm (giới hạn tối đa 2 đơn đang chờ cùng lúc để tránh đặt ảo) và nhận mã QR đơn hàng.
- Xem lịch sử đơn hàng, chủ động hủy đơn (hủy trước giờ đóng khung nhận 30 phút sẽ miễn phí; hủy muộn hoặc không đến nhận quá 3 lần sẽ bị tạm khóa đặt hàng).
- Đánh giá đơn hàng sau khi hoàn tất và xem tổng khối lượng thực phẩm đã giải cứu.

### Cửa hàng (Merchant)
- Đăng bán, chỉnh sửa và theo dõi số lượng sản phẩm cận hạn (đang bán, đã được đặt giữ, đã bán, đã hết hạn).
- Thu hồi khẩn cấp sản phẩm khi phát hiện vấn đề an toàn thực phẩm (tự động hủy các đơn đang chờ mà không tính lỗi cho khách).
- Quản lý các khung giờ nhận hàng trong ngày.
- Xác nhận mã QR theo 2 bước tại quầy: kiểm tra thông tin đơn hàng trước, sau đó xác nhận đã thu tiền mặt và giao hàng.

### Quản trị viên (Admin)
- Xem thống kê tổng quan của hệ thống (số đơn hoàn thành, doanh thu, khối lượng thực phẩm giải cứu).
- Phê duyệt hồ sơ cửa hàng mới đăng ký.
- Thêm, sửa, xóa danh mục sản phẩm.
- Xem danh sách tài khoản bị khóa và miễn giảm phạt (mở khóa) khi cần thiết.

---

## 3. Công nghệ sử dụng

- **Giao diện (Frontend):** React 18, Vite, Tailwind CSS
- **Máy chủ (Backend):** Node.js, Express.js
- **Cơ sở dữ liệu:** MySQL 8.0
- **Kiểm thử & Đóng gói:** Jest, Supertest, Docker Compose

---

## 4. Cấu trúc thư mục

```text
anti-food-waste-platform/
├── frontend/            # Mã nguồn giao diện web (React + Vite)
├── backend/             # Mã nguồn API, xử lý nghiệp vụ và kiểm thử (Node.js)
├── database/            # File schema.sql định nghĩa các bảng MySQL
├── nginx/               # Cấu hình Reverse Proxy khi chạy bằng Docker
└── docker-compose.yml   # File chạy toàn bộ hệ thống bằng Docker (tùy chọn)
```

---

## 5. Hướng dẫn cài đặt và chạy chương trình

### Yêu cầu môi trường
- **Node.js** phiên bản 20 trở lên
- **MySQL Server** phiên bản 8.0 trở lên (đang chạy ở cổng `3306`)

### Bước 1: Tải mã nguồn về máy
```bash
git clone https://github.com/vanthanhtra77/anti-food-waste-platform.git
cd anti-food-waste-platform
```

### Bước 2: Cấu hình, khởi tạo dữ liệu mẫu và chạy Backend
Mở terminal tại thư mục gốc dự án:

```bash
cd backend
```

Tạo file cấu hình `.env` từ file mẫu (trên Windows dùng `copy .env.example .env`, trên macOS/Linux dùng `cp .env.example .env`), sau đó mở file `backend/.env` và chỉnh lại `DB_USER`, `DB_PASSWORD` cho khớp với MySQL trên máy bạn.

Tiếp theo, cài đặt thư viện, tạo cơ sở dữ liệu mẫu và chạy máy chủ Backend:

```bash
npm install
npm run db:seed
npm run dev
```

- Lệnh `npm run db:seed` sẽ tự động tạo cơ sở dữ liệu `anti_food_waste_db`, tạo toàn bộ bảng và thêm sẵn dữ liệu mẫu (cửa hàng, sản phẩm còn hạn, tài khoản thử nghiệm).
- Sau khi chạy thành công, Backend lắng nghe tại: `http://localhost:4000`

### Bước 3: Chạy Frontend
Mở một cửa sổ terminal mới tại thư mục gốc dự án:

```bash
cd frontend
npm install
npm run dev
```

Mở trình duyệt và truy cập địa chỉ: `http://localhost:5173`

> **Tùy chọn chạy bằng Docker:** Nếu máy đã cài Docker Desktop, bạn có thể tạo file `.env` từ `.env.example` ở thư mục gốc, chạy `docker compose up -d --build`, sau đó truy cập ứng dụng tại `http://localhost`.

---

## 6. Tài khoản mẫu để kiểm thử

Sau khi chạy lệnh `npm run db:seed`, bạn có thể đăng nhập bằng các tài khoản mẫu sau (mật khẩu chung là **`Password@123`**):

| Vai trò | Email | Ghi chú |
|---|---|---|
| Khách hàng | `customer.tra@gmail.com` | Tài khoản hoạt động bình thường |
| Khách hàng (bị khóa) | `customer.tuan@gmail.com` | Dùng để kiểm thử trường hợp tài khoản bị khóa do vi phạm nhiều lần |
| Cửa hàng | `owner.touslesjours@gmail.com` | Quản lý sản phẩm, khung giờ và xác nhận mã QR |
| Quản trị viên | `admin@antifoodwaste.vn` | Duyệt cửa hàng, quản lý danh mục và mở khóa tài khoản |

---

## 7. Chạy kiểm thử tự động

**Kiểm thử Backend** (yêu cầu MySQL đang chạy):
```bash
cd backend
npm test
```

**Kiểm thử Frontend:**
```bash
cd frontend
npm run test:unit
```
