# EcoRescue — Hệ thống Bán và Giải cứu Thực phẩm Cận ngày tại TP. Quy Nhơn

- **Học phần:** Thực hành Chuyên ngành Công nghệ Phần mềm (SEPR)
- **Sinh viên thực hiện:** Văn Thanh Trà (MSV: `4651050286`)
- **Giảng viên hướng dẫn:** ThS. Phạm Văn Việt

---

## 1. Giới thiệu dự án

Nhiều tiệm bánh, siêu thị mini và cửa hàng thực phẩm thường có các sản phẩm sắp đến hạn sử dụng nhưng vẫn còn chất lượng tốt; nếu không bán kịp trong ngày sẽ phải bỏ đi gây lãng phí.

**EcoRescue** là ứng dụng web kết nối các cửa hàng này với người tiêu dùng ở gần tại **TP. Quy Nhơn** thông qua bản đồ tương tác **Leaflet**. Cửa hàng có thể đăng bán thực phẩm cận hạn với mức giá ưu đãi (tự động giảm sâu cận giờ `-20% / -40%` hoặc chia sẻ **giải cứu 0đ cộng đồng** cuối ca), còn khách hàng có thể tìm kiếm món ăn gần mình, đặt giữ chỗ trước trên web, sau đó đến trực tiếp cửa hàng xuất trình mã QR để nhận món (thanh toán tiền mặt với đơn có phí hoặc nhận miễn phí với suất `0đ`).

---

## 2. Các chức năng chính

### Khách hàng
- Đăng ký, đăng nhập, cập nhật thông tin cá nhân và đổi mật khẩu.
- Tìm kiếm thực phẩm cận hạn quanh **TP. Quy Nhơn** trên **bản đồ tương tác Leaflet** (hỗ trợ 4 mốc chọn nhanh), lọc theo danh mục, nhóm giảm sâu cận giờ / **giải cứu 0đ cộng đồng** và sắp xếp theo giá.
- Xem đánh giá thực tế của cửa hàng trước khi đặt giữ chỗ (giới hạn tối đa 2 đơn đang chờ cùng lúc và tối đa **2 suất/đơn** với món `0đ` cộng đồng để chia sẻ công bằng) và nhận mã QR đơn hàng.
- Xem lịch sử đơn hàng, chủ động hủy đơn (hủy trước giờ đóng khung nhận 30 phút sẽ miễn phí; hủy muộn hoặc không đến nhận quá 3 lần sẽ bị tạm khóa đặt hàng).
- Đánh giá đơn hàng sau khi hoàn tất và xem tổng khối lượng thực phẩm đã giải cứu.
- Trò chuyện cùng **EcoBot (Trợ lý Giải cứu AI)** góc dưới màn hình để tìm suất `0đ`, lọc món theo ngân sách & thành phần dị ứng, tra cứu hạn hủy miễn phí và bấm **Đặt giữ ngay** trực tiếp từ thẻ món gợi ý.

### Cửa hàng (Merchant)
- Tự đăng ký hồ sơ đối tác cửa hàng trực tuyến (chờ quản trị viên phê duyệt) và cập nhật cài đặt địa chỉ, tọa độ GPS, giờ mở/đóng cửa.
- Đăng bán, chỉnh sửa, bật giảm giá động cận giờ (`-20%` khi còn `≤ 3 giờ`, `-40%` khi còn `≤ 90 phút`), chuyển đổi sang **Giải cứu 0đ Cộng đồng chỉ với 1 chạm** và theo dõi số lượng sản phẩm cận hạn 4 trạng thái (đang bán, đã được đặt giữ, đã bán, đã hết hạn).
- Thu hồi khẩn cấp sản phẩm khi phát hiện vấn đề an toàn thực phẩm (tự động hủy các đơn đang chờ mà không tính lỗi cho khách).
- Quản lý và tạo nhanh các khung giờ nhận hàng mẫu trong ngày.
- Xác nhận mã QR theo 2 bước tại quầy hỗ trợ **quét trực tiếp bằng Camera trình duyệt**, quét từ ảnh QR hoặc nhập mã dự phòng: kiểm tra thông tin đơn hàng trước, sau đó xác nhận bàn giao (thu tiền mặt với đơn có phí hoặc trao suất với đơn `0đ`).
- Theo dõi biểu đồ xu hướng giải cứu 7 ngày, tỷ trọng 4 trạng thái tồn kho, xuất báo cáo CSV và xem đánh giá từ khách hàng.

### Quản trị viên (Admin)
- Xem thống kê tổng quan, biểu đồ tác động giải cứu 7 ngày toàn TP. Quy Nhơn, đóng góp theo danh mục và xuất báo cáo CSV.
- Phê duyệt, từ chối hoặc tạm đình chỉ hồ sơ cửa hàng đối tác.
- Thêm, sửa, xóa / tạm ẩn danh mục sản phẩm.
- Xem danh sách tài khoản bị khóa, miễn giảm phạt (mở khóa tức thời), kiểm duyệt đánh giá khách hàng (ẩn / khôi phục hiển thị) và quản lý trạng thái tài khoản thành viên.

---

## 3. Công nghệ sử dụng

- **Giao diện (Frontend):** React 18, Vite, Tailwind CSS, Leaflet (bản đồ OpenStreetMap)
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

Tạo file cấu hình `.env` từ file mẫu (trên Windows dùng `copy .env.example .env`, trên macOS/Linux dùng `cp .env.example .env`), sau đó mở file `backend/.env` và chỉnh lại `DB_USER`, `DB_PASSWORD` cho khớp với MySQL trên máy bạn. *(Tùy chọn: có thể điền thêm `GEMINI_API_KEY` để bật chế độ hội thoại Gemini Flash cho EcoBot; nếu để trống, EcoBot tự động vận hành ở chế độ Trợ lý Nội bộ gắn dữ liệu MySQL thực).*

Tiếp theo, cài đặt thư viện, tạo cơ sở dữ liệu mẫu và chạy máy chủ Backend:

```bash
npm install
npm run db:seed
npm run dev
```

- Lệnh `npm run db:seed` sẽ tự động tạo cơ sở dữ liệu `anti_food_waste_db`, tạo toàn bộ bảng và thêm sẵn dữ liệu mẫu tại TP. Quy Nhơn (5 cửa hàng, 9 sản phẩm còn hạn/giảm sâu/`0đ`, tài khoản thử nghiệm).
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
