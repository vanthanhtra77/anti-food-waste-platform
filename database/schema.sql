-- =============================================================================
-- HE THONG BAN VA GIAI CUU THUC PHAM CAN NGAY (ANTI-FOOD WASTE PLATFORM)
-- PRODUCTION DATABASE SCHEMA & INITIAL SEED SCRIPT (MySQL 8.0 / InnoDB)
-- =============================================================================
-- Hoc phan: Thuc hanh chuyen nganh Cong nghe Phan mem (SEPR)
-- Tac gia: Van Thanh Tra - MSV: 4651050286
-- Giao vien huong dan: ThS. Pham Van Viet
-- Target RDBMS: MySQL 8.0+ (Strict SQL Mode, InnoDB, utf8mb4_unicode_ci)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. KHOI TAO CSDL & CAU HINH THIET LAP PHIEN
-- -----------------------------------------------------------------------------
CREATE DATABASE IF NOT EXISTS anti_food_waste_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE anti_food_waste_db;

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- -----------------------------------------------------------------------------
-- 1. XOA CAC BANG NEU DA TON TAI (Theo thu tu phu thuoc khoa ngoai nguoc)
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS reviews;
DROP TABLE IF EXISTS penalty_logs;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS pickup_slots;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS stores;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- =============================================================================
-- PHAN I: DINH NGHIA CAU TRUC BANG (DATA DEFINITION LANGUAGE - DDL)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Bang 1: users (Tai khoan nguoi dung, phan quyen RBAC & che tai khoa No-Show)
-- -----------------------------------------------------------------------------
CREATE TABLE users (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh dinh danh nguoi dung',
    email VARCHAR(100) NOT NULL UNIQUE COMMENT 'Email dang nhap duy nhat toan he thong',
    password_hash VARCHAR(255) NOT NULL COMMENT 'Mat khau bam mot chieu Bcrypt (cost factor = 10)',
    full_name VARCHAR(100) NOT NULL COMMENT 'Ho va ten day du cua nguoi dung',
    phone VARCHAR(20) NOT NULL COMMENT 'So dien thoai lien he nhan hang / xac minh SMS',
    role ENUM('CUSTOMER', 'MERCHANT', 'ADMIN') NOT NULL COMMENT 'Phan quyen nguoi dung theo mo hinh RBAC',
    penalty_until DATETIME NULL DEFAULT NULL COMMENT 'Moc thoi gian bi khoa quyen dat giu do vi pham No-Show BR-06 (NULL neu khong bi khoa)',
    status ENUM('ACTIVE', 'LOCKED') NOT NULL DEFAULT 'ACTIVE' COMMENT 'Trang thai hoat dong cua tai khoan',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem tao tai khoan',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thoi diem cap nhat gan nhat',
    
    -- Chi muc toi uu hoa
    INDEX idx_users_role_status (role, status),
    INDEX idx_users_penalty_until (penalty_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang nguoi dung va phan quyen he thong';

-- -----------------------------------------------------------------------------
-- Bang 2: stores (Ho so cua hang doi tac / chi nhanh tiem banh / sieu thi mini)
-- -----------------------------------------------------------------------------
CREATE TABLE stores (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh dinh danh cua hang',
    owner_user_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai toi users(id) dai dien chu so huu',
    store_name VARCHAR(150) NOT NULL COMMENT 'Ten thuong hieu cua hang / chi nhanh',
    address VARCHAR(255) NOT NULL COMMENT 'Dia chi vat ly don khach nhan hang',
    latitude DECIMAL(10, 8) NOT NULL COMMENT 'Vi do GPS phuc vu tinh khoang cach Haversine',
    longitude DECIMAL(11, 8) NOT NULL COMMENT 'Kinh do GPS phuc vu tinh khoang cach Haversine',
    open_time TIME NOT NULL COMMENT 'Gio mo cua don khach hang ngay',
    close_time TIME NOT NULL COMMENT 'Gio dong cua cua hang hang ngay',
    cut_off_minutes INT UNSIGNED NOT NULL DEFAULT 45 COMMENT 'So phut ngung nhan don truoc gio dong cua (BR-02)',
    approval_status ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED') NOT NULL DEFAULT 'PENDING_APPROVAL' COMMENT 'Trang thai xet duyet ho so merchant boi Admin',
    license_url VARCHAR(255) NULL DEFAULT NULL COMMENT 'Duong dan chung nhan dang ky kinh doanh / ATVSTP',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem dang ky ho so',
    
    -- Rang buoc toan ven du lieu
    CONSTRAINT fk_stores_owner_user FOREIGN KEY (owner_user_id) 
        REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_stores_operating_hours CHECK (close_time > open_time),
    CONSTRAINT chk_stores_cut_off CHECK (cut_off_minutes >= 15 AND cut_off_minutes <= 180),
    
    -- Chi muc toi uu hoa truy van khong gian va kiem duyet
    INDEX idx_stores_lat_lng (latitude, longitude) COMMENT 'Toi uu loc khong gian Haversine Geolocation',
    INDEX idx_stores_approval (approval_status),
    INDEX idx_stores_owner (owner_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang ho so cua hang merchant doi tac';

-- -----------------------------------------------------------------------------
-- Bang 3: categories (Danh muc nganh hang thuc pham giai cuu)
-- -----------------------------------------------------------------------------
CREATE TABLE categories (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh danh muc nganh hang',
    name VARCHAR(50) NOT NULL UNIQUE COMMENT 'Ten danh muc (Banh mi, Com, Trai cay, Do uong...)',
    description TEXT NULL DEFAULT NULL COMMENT 'Mo ta chi tiet nganh hang',
    is_active BOOLEAN NOT NULL DEFAULT TRUE COMMENT 'Trang thai kich hoat danh muc',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem khoi tao danh muc'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang danh muc nganh hang thuc pham';

-- -----------------------------------------------------------------------------
-- Bang 4: products (Lo thuc pham can date & Mo hinh bao toan ton kho 4 trang thai)
-- RANG BUOC NGHIEP VU COT LOI (BR-03 & BR-04):
-- initial_stock = available_stock + reserved_stock + sold_stock + expired_unsold_stock
-- discount_price < original_price (price_discounted < price_original)
-- -----------------------------------------------------------------------------
CREATE TABLE products (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh dinh danh lo thuc pham',
    store_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi cua hang dang ban',
    category_id INT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi danh muc phan loai',
    name VARCHAR(150) NOT NULL COMMENT 'Ten mon an / goi thuc pham giai cuu',
    original_price DECIMAL(10, 2) NOT NULL COMMENT 'Gia niem yet ban dau cua san pham',
    discount_price DECIMAL(10, 2) NOT NULL COMMENT 'Gia giai cuu co so (0 neu dang mo Giai cuu 0d cong dong)',
    auto_markdown_enabled BOOLEAN NOT NULL DEFAULT TRUE COMMENT 'Bat giam gia dong tu dong cang sat han su dung',
    allow_free_rescue BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Cho phep tu dong chuyen sang Giai cuu 0d cong dong o gio chot',
    unit_weight_kg DECIMAL(6, 2) NOT NULL COMMENT 'Khoi luong tinh 1 don vi mon an (kg) dung tinh order_saved_kg',
    allergen_info TEXT NULL DEFAULT NULL COMMENT 'Thong tin canh bao di ung (bot mi, sua, trung, lac...)',
    storage_condition VARCHAR(100) NOT NULL COMMENT 'Dieu kien bao quan chuan (nhiet do thuong, ngan mat 2-8C)',
    expiry_time DATETIME NOT NULL COMMENT 'Thoi diem het han tieu dung thuc pham (BR-04)',
    initial_stock INT UNSIGNED NOT NULL COMMENT 'Tong so luong mo ban ban dau cua lo hang',
    available_stock INT UNSIGNED NOT NULL COMMENT 'So luong con kha dung cho khach dat giu tren san',
    reserved_stock INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'So luong dang bi tam giu boi cac don hang PENDING',
    sold_stock INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'So luong da hoan tat ban giao va thu tien tai quay',
    expired_unsold_stock INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'So luong hong, bi huy do qua han hoac thu hoi ATVSTP',
    status ENUM('ACTIVE', 'HIDDEN', 'RECALLED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE' COMMENT 'Trang thai kinh doanh cua lo hang',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem dang ban lo hang',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thoi diem cap nhat gan nhat',
    
    -- Rang buoc toan ven khoa ngoai
    CONSTRAINT fk_products_store FOREIGN KEY (store_id) 
        REFERENCES stores(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_products_category FOREIGN KEY (category_id) 
        REFERENCES categories(id) ON DELETE RESTRICT ON UPDATE CASCADE,
        
    -- Rang buoc gia ban va khoi luong (cho phep discount_price = 0 doi voi suat Giai cuu 0d cong dong)
    CONSTRAINT chk_products_original_price CHECK (original_price > 0),
    CONSTRAINT chk_products_discount_price CHECK (discount_price >= 0 AND discount_price < original_price),
    CONSTRAINT chk_products_unit_weight CHECK (unit_weight_kg > 0),
    
    -- RANG BUOC CAN BANG TON KHO 4 TRANG THAI (INVENTORY CONSERVATION BR-03)
    CONSTRAINT chk_products_stock_balance CHECK (
        initial_stock = (available_stock + reserved_stock + sold_stock + expired_unsold_stock)
    ),
    CONSTRAINT chk_products_stocks_non_neg CHECK (
        initial_stock >= 0 AND 
        available_stock >= 0 AND 
        reserved_stock >= 0 AND 
        sold_stock >= 0 AND 
        expired_unsold_stock >= 0
    ),
    
    -- Chi muc toi uu hoa
    INDEX idx_products_store (store_id),
    INDEX idx_products_category (category_id),
    INDEX idx_products_expiry (expiry_time) COMMENT 'Toi uu loc han su dung NOW() < expiry_time',
    INDEX idx_products_status_stock (status, available_stock) COMMENT 'Toi uu loc san pham ACTIVE va con hang',
    INDEX idx_products_store_status (store_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang san pham va lo thuc pham giai cuu';

-- -----------------------------------------------------------------------------
-- Bang 5: pickup_slots (Khung gio hen nhan hang tai quay cua hang)
-- Kiem soat suc chua chong un tac tai diem nhan (BR-02)
-- -----------------------------------------------------------------------------
CREATE TABLE pickup_slots (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh dinh danh khung gio hen nhan',
    store_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi cua hang so huu slot',
    slot_date DATE NOT NULL COMMENT 'Ngay hen nhan hang (YYYY-MM-DD)',
    slot_start DATETIME NOT NULL COMMENT 'Thoi diem bat dau khung gio nhan',
    slot_end DATETIME NOT NULL COMMENT 'Thoi diem ket thuc khung gio nhan',
    max_orders INT UNSIGNED NOT NULL COMMENT 'Suc chua toi da so don hang tiep nhan trong slot',
    current_orders INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Tong so don hang dang giu hoac da hoan tat trong khung gio',
    
    -- Rang buoc toan ven
    CONSTRAINT fk_slots_store FOREIGN KEY (store_id) 
        REFERENCES stores(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT chk_slots_max_orders CHECK (max_orders > 0),
    CONSTRAINT chk_slots_current_orders CHECK (current_orders <= max_orders),
    CONSTRAINT chk_slots_time_valid CHECK (slot_end > slot_start),
    
    -- Chi muc toi uu hoa
    INDEX idx_slots_store_date (store_id, slot_date) COMMENT 'Toi uu truy van lich nhan hang theo ngay cua store',
    INDEX idx_slots_store_window (store_id, slot_date, slot_start, slot_end)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang khung gio hen nhan hang tai quay cua hang';

-- -----------------------------------------------------------------------------
-- Bang 6: orders (Don dat giu thuc pham, ve QR check-in & thanh toan COD)
-- PHI CHUAN HOA CO CHU DICH (INTENTIONAL DENORMALIZATION):
-- total_amount: Luu snapshot tai chinh bat bien (Point-in-time Financial Snapshot)
-- order_saved_kg: Luu snapshot chi so moi truong tinh theo qty * unit_weight_kg
-- -----------------------------------------------------------------------------
CREATE TABLE orders (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh don hang',
    order_code VARCHAR(12) NOT NULL UNIQUE COMMENT 'Ma code don hang ngan gon duy nhat (8-12 ky tu)',
    customer_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi khach hang users(id)',
    store_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi cua hang stores(id)',
    product_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi san pham products(id)',
    pickup_slot_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi khung gio pickup_slots(id)',
    quantity INT UNSIGNED NOT NULL COMMENT 'So luong dat giu (1 den 5 don vi - BR-01)',
    unit_price DECIMAL(10, 2) NOT NULL COMMENT 'Don gia thanh ly tai thoi diem dat giu',
    total_amount DECIMAL(10, 2) NOT NULL COMMENT 'Tong tien COD can thu tai quay (Snapshot bat bien)',
    order_saved_kg DECIMAL(6, 2) NOT NULL COMMENT 'Khoi luong thuc pham giai cuu (Snapshot bat bien)',
    qr_token_hash VARCHAR(64) NOT NULL COMMENT 'Ma bam SHA-256 xac thuc chu ky so HMAC-SHA256 tren ve QR',
    expires_at DATETIME NOT NULL COMMENT 'Han chot nhan hang: MIN(slot_end + 15m, expiry_time, close_time)',
    order_status ENUM(
        'PENDING', 
        'COMPLETED', 
        'CANCELLED_BY_CUSTOMER', 
        'CANCELLED_LATE', 
        'CANCELLED_BY_MERCHANT', 
        'CANCELLED_BY_SAFETY', 
        'EXPIRED'
    ) NOT NULL DEFAULT 'PENDING' COMMENT 'Trang thai vong doi don hang theo Ma tran BR-05',
    payment_status ENUM(
        'UNPAID', 
        'PAID_AT_STORE', 
        'VOIDED'
    ) NOT NULL DEFAULT 'UNPAID' COMMENT 'Trang thai thanh toan tien mat COD tai quay',
    cancel_reason VARCHAR(255) NULL DEFAULT NULL COMMENT 'Ly do huy don hang neu bi huy boi Merchant/Safety',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem tao yeu cau dat giu',
    completed_at DATETIME NULL DEFAULT NULL COMMENT 'Thoi diem quet QR ban giao va thu COD thanh cong',
    
    -- Rang buoc toan ven khoa ngoai
    CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) 
        REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_orders_store FOREIGN KEY (store_id) 
        REFERENCES stores(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_orders_product FOREIGN KEY (product_id) 
        REFERENCES products(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_orders_pickup_slot FOREIGN KEY (pickup_slot_id) 
        REFERENCES pickup_slots(id) ON DELETE RESTRICT ON UPDATE CASCADE,
        
    -- Rang buoc kiem tra (cho phep unit_price = 0 doi voi don Giai cuu 0d cong dong)
    CONSTRAINT chk_orders_quantity CHECK (quantity >= 1 AND quantity <= 5),
    CONSTRAINT chk_orders_unit_price CHECK (unit_price >= 0),
    CONSTRAINT chk_orders_total_amount CHECK (total_amount = (quantity * unit_price)),
    CONSTRAINT chk_orders_saved_kg CHECK (order_saved_kg > 0),
    
    -- Chi muc toi uu hoa cao do theo yeu cau kien truc
    INDEX idx_orders_status_expires (order_status, expires_at) 
        COMMENT 'Phuc vu Worker quet don het han FOR UPDATE SKIP LOCKED moi 60 giay',
    INDEX idx_orders_user_status_expires (customer_id, order_status, expires_at) 
        COMMENT 'Phuc vu kiem tra khach hang khong vuot qua 2 don PENDING dong thoi (BR-01)',
    INDEX idx_orders_store_status (store_id, order_status),
    INDEX idx_orders_pickup_slot (pickup_slot_id),
    INDEX idx_orders_product (product_id),
    INDEX idx_orders_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang don hang dat giu va xac thuc QR';

-- -----------------------------------------------------------------------------
-- Bang 7: penalty_logs (Nhat ky xu phat vi pham No-Show / Huy muon)
-- RANG BUOC UNIQUE ORDER_ID DAM BAO TINH IDEMPOTENT (BR-06)
-- -----------------------------------------------------------------------------
CREATE TABLE penalty_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh dinh danh ban ghi phat',
    order_id BIGINT UNSIGNED NOT NULL UNIQUE COMMENT 'Khoa ngoai duy nhat chong ghi phat trung lap (Idempotence BR-06)',
    customer_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai lien ket toi nguoi dung bi xu phat',
    violation_type ENUM('NO_SHOW', 'LATE_CANCEL') NOT NULL COMMENT 'Loai vi pham: NO_SHOW (khong den), LATE_CANCEL (huy sat gio)',
    status ENUM('ACTIVE', 'SERVED', 'WAIVED') NOT NULL DEFAULT 'ACTIVE' COMMENT 'Trang thai phat: ACTIVE (hieu luc), SERVED (da chap hanh), WAIVED (duoc mien boi Admin)',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem ghi nhan vi pham',
    waived_at DATETIME NULL DEFAULT NULL COMMENT 'Thoi diem Admin mien phat',
    waived_by BIGINT UNSIGNED NULL DEFAULT NULL COMMENT 'Khoa ngoai toi users(id) cua Admin thuc hien mien phat',
    waived_reason VARCHAR(255) NULL DEFAULT NULL COMMENT 'Ly do can cu mien phat khach quan',
    
    -- Rang buoc toan ven khoa ngoai
    CONSTRAINT fk_penalties_order FOREIGN KEY (order_id) 
        REFERENCES orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_penalties_customer FOREIGN KEY (customer_id) 
        REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_penalties_waived_by FOREIGN KEY (waived_by) 
        REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
    
    -- Chi muc toi uu hoa dem loi vi pham trong cua so 30 ngay
    INDEX idx_penalty_customer_window (customer_id, status, created_at) 
        COMMENT 'Dem so loi ACTIVE trong 30 ngay gan nhat phuc vu khoa 7 ngay (BR-06)'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang nhat ky xu phat No-Show idempotent';

-- -----------------------------------------------------------------------------
-- Bang 8: reviews (Danh gia chat luong thuc pham va trai nghiem tai quay)
-- RANG BUOC UNIQUE ORDER_ID: 1 don hang COMPLETED chi duoc danh gia 1 lan
-- -----------------------------------------------------------------------------
CREATE TABLE reviews (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoa chinh danh gia',
    order_id BIGINT UNSIGNED NOT NULL UNIQUE COMMENT 'Khoa ngoai duy nhat: moi don chi duoc danh gia mot lan',
    customer_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai toi khach hang viet danh gia',
    store_id BIGINT UNSIGNED NOT NULL COMMENT 'Khoa ngoai toi cua hang duoc danh gia',
    rating TINYINT UNSIGNED NOT NULL COMMENT 'Diem danh gia tu 1 den 5 sao',
    comment TEXT NULL DEFAULT NULL COMMENT 'Noi dung nhan xet cua khach hang',
    status ENUM('VISIBLE', 'HIDDEN_BY_ADMIN') NOT NULL DEFAULT 'VISIBLE' COMMENT 'Trang thai kiem duyet noi dung danh gia',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thoi diem gui danh gia',
    
    -- Rang buoc toan ven khoa ngoai
    CONSTRAINT fk_reviews_order FOREIGN KEY (order_id) 
        REFERENCES orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_reviews_customer FOREIGN KEY (customer_id) 
        REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_reviews_store FOREIGN KEY (store_id) 
        REFERENCES stores(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT chk_reviews_rating CHECK (rating >= 1 AND rating <= 5),
    
    -- Chi muc toi uu hoa
    INDEX idx_reviews_store_rating (store_id, rating),
    INDEX idx_reviews_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang danh gia chat luong don hang';


-- =============================================================================
-- PHAN II: DU LIEU MAU KHOI TAO THUC TE (REALISTIC PRODUCTION SEED DATA)
-- Du lieu chuan bi cho TP. Quy Nhon: Toa do GPS quanh DH Quy Nhon, Nguyen Tat Thanh, Xuan Dieu, Vung Chua, Phan Boi Chau
-- Mat khau mau: "Password@123" (Bcrypt hash: $2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SEED USERS (Admin, Merchants, Customers)
-- -----------------------------------------------------------------------------
INSERT INTO users (id, email, password_hash, full_name, phone, role, penalty_until, status, created_at) VALUES
-- Quan tri vien (ADMIN)
(1, 'admin@antifoodwaste.vn', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Nguyễn Văn Quản Trị', '0901000001', 'ADMIN', NULL, 'ACTIVE', '2026-10-01 08:00:00'),

-- Dai dien chu cua hang (MERCHANT)
(2, 'owner.touslesjours@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Trần Minh Bakery', '0903111222', 'MERCHANT', NULL, 'ACTIVE', '2026-10-02 09:00:00'),
(3, 'owner.genshai@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Lê Thị Thu Hà', '0903333444', 'MERCHANT', NULL, 'ACTIVE', '2026-10-03 10:00:00'),
(4, 'owner.annamec@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Phạm Quốc Bảo', '0903555666', 'MERCHANT', NULL, 'ACTIVE', '2026-10-04 11:00:00'),
(5, 'owner.dalatdeli@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Võ Hoàng Nam', '0903777888', 'MERCHANT', NULL, 'ACTIVE', '2026-10-05 14:00:00'),

-- Khach hang tieu dung (CUSTOMER)
(6, 'customer.tra@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Văn Thanh Trà', '0912123456', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-10 08:30:00'),
(7, 'customer.lan@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Nguyễn Thị Mai Lan', '0912654321', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-11 09:15:00'),
(8, 'customer.hung@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Hoàng Quốc Hưng', '0918778899', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-12 11:20:00'),
(9, 'customer.vy@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Trần Thảo Vy', '0918112233', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-13 14:45:00'),
(10, 'customer.tuan@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Đặng Anh Tuấn', '0918445566', 'CUSTOMER', '2026-11-20 22:00:00', 'ACTIVE', '2026-10-14 16:10:00');

-- -----------------------------------------------------------------------------
-- 2. SEED STORES (Cua hang doi tac tai TP. Quy Nhon voi toa do GPS thuc te)
-- -----------------------------------------------------------------------------
INSERT INTO stores (id, owner_user_id, store_name, address, latitude, longitude, open_time, close_time, cut_off_minutes, approval_status, license_url, created_at) VALUES
(1, 2, 'Tous Les Jours Bakery — Nguyễn Tất Thành, Quy Nhơn', '08 Nguyễn Tất Thành, P. Lê Hồng Phong, TP. Quy Nhơn', 13.76110000, 109.21950000, '06:30:00', '21:30:00', 45, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/touslesjours_qn.pdf', '2026-10-02 09:30:00'),
(2, 3, 'Siêu thị Thực phẩm Sạch Genshai — KĐT Vũng Chua (GO! Quy Nhơn)', 'Khu Đô thị Vũng Chua, P. Ghềnh Ráng, TP. Quy Nhơn', 13.75340000, 109.20590000, '07:00:00', '22:00:00', 45, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/genshai_qn.pdf', '2026-10-03 10:30:00'),
(3, 4, 'Annam Deli & Mart — Xuân Diệu, Quy Nhơn', '128 Xuân Diệu, P. Hải Cảng, TP. Quy Nhơn', 13.76380000, 109.22250000, '07:30:00', '21:00:00', 60, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/annam_qn.pdf', '2026-10-04 11:30:00'),
(4, 5, 'Dalat Mart Thực phẩm Tươi — Phan Bội Châu, Quy Nhơn', '215 Phan Bội Châu, P. Trần Hưng Đạo, TP. Quy Nhơn', 13.77880000, 109.22980000, '06:00:00', '21:00:00', 30, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/dalatmart_qn.pdf', '2026-10-05 14:30:00');

-- -----------------------------------------------------------------------------
-- 3. SEED CATEGORIES (Danh muc nganh hang)
-- -----------------------------------------------------------------------------
INSERT INTO categories (id, name, description, is_active, created_at) VALUES
(1, 'Bánh mì & Bánh ngọt', 'Các loại bánh mì nướng trong ngày, bánh sandwich, croissant, mousse cần giải cứu trước đêm', TRUE, '2026-10-01 08:30:00'),
(2, 'Món ăn chế biến sẵn', 'Suất cơm hộp văn phòng, salad rau trộn, sushi, mì xào chế biến trong ngày', TRUE, '2026-10-01 08:30:00'),
(3, 'Trái cây & Rau củ tươi', 'Trái cây chín cây, rau củ tươi sạch cần tiêu thụ sớm trong 24–48 giờ', TRUE, '2026-10-01 08:30:00'),
(4, 'Sữa & Sản phẩm bơ sữa', 'Sữa tươi thanh trùng, sữa chua, phô mai cận hạn 1–3 ngày', TRUE, '2026-10-01 08:30:00'),
(5, 'Đồ uống & Nước ép', 'Nước ép trái cây tươi nguyên chất, trà sữa đóng chai dùng trong ngày', TRUE, '2026-10-01 08:30:00');

-- -----------------------------------------------------------------------------
-- 4. SEED PRODUCTS (San pham voi phuong trinh bao toan kho BR-03 tuyet doi)
-- initial_stock = available_stock + reserved_stock + sold_stock + expired_unsold_stock
-- discount_price >= 0 AND discount_price < original_price
-- -----------------------------------------------------------------------------
INSERT INTO products (
    id, store_id, category_id, name, original_price, discount_price,
    auto_markdown_enabled, allow_free_rescue,
    unit_weight_kg, allergen_info, storage_condition, expiry_time,
    initial_stock, available_stock, reserved_stock, sold_stock, expired_unsold_stock,
    status, created_at
) VALUES
-- Store 1: Tous Les Jours Quy Nhon (19 = 12 + 3 + 4 + 0) — Bat giam gia dong & tu dong 0d gio chot
(1, 1, 1, 'Bánh mì Baguette Artisan Pháp (Nướng trong ngày)', 35000.00, 15000.00, TRUE, TRUE, 0.35, 'Bột mì, Men bánh mì', 'Nhiệt độ phòng (25°C)', '2026-11-20 21:00:00', 19, 12, 3, 4, 0, 'ACTIVE', '2026-11-13 08:00:00'),

-- Store 1: Tous Les Jours Quy Nhon (12 = 10 + 0 + 2 + 0) — Giam gia dong tieu chuan
(2, 1, 1, 'Bánh Croissant Bơ Pháp Cận Giờ', 45000.00, 20000.00, TRUE, FALSE, 0.20, 'Sữa, Bơ, Trứng, Bột mì', 'Nhiệt độ phòng (25°C)', '2026-11-20 21:00:00', 12, 10, 0, 2, 0, 'ACTIVE', '2026-11-13 08:00:00'),

-- Store 2: Genshai Quy Nhon (8 = 6 + 0 + 1 + 1) — Giam gia dong can gio
(3, 2, 2, 'Cơm Gà Teriyaki Thượng Hạng (Chế biến buổi trưa)', 75000.00, 35000.00, TRUE, FALSE, 0.50, 'Đậu nành, Mè', 'Giữ ấm hoặc hâm nóng trước khi ăn', '2026-11-20 21:30:00', 8, 6, 0, 1, 1, 'ACTIVE', '2026-11-13 11:00:00'),

-- Store 2: Genshai Quy Nhon (6 = 5 + 0 + 0 + 1) — Suat Giai cuu 0d cong dong
(4, 2, 2, 'Hộp Salad Ức Gà Sốt Mè Rang — Chia sẻ 0đ cuối ca', 60000.00, 0.00, TRUE, TRUE, 0.35, 'Mè rang, Trứng gà', 'Ngăn mát tủ lạnh 2–8°C', '2026-11-20 21:30:00', 6, 5, 0, 0, 1, 'ACTIVE', '2026-11-13 11:30:00'),

-- Store 3: Annam Deli Xuan Dieu (10 = 6 + 0 + 4 + 0)
(5, 3, 3, 'Combo Táo Envy New Zealand Cận Hạn (Túi 1kg)', 110000.00, 45000.00, TRUE, TRUE, 1.00, 'Không có', 'Bảo quản mát 4–10°C', '2026-11-21 20:00:00', 10, 6, 0, 4, 0, 'ACTIVE', '2026-11-13 09:00:00'),

-- Store 4: Dalat Mart Phan Boi Chau (23 = 15 + 0 + 6 + 2)
(6, 4, 4, 'Sữa Tươi Thanh Trùng DalatMilk 950ml Cận Hạn 2 Ngày', 48000.00, 22000.00, TRUE, FALSE, 0.95, 'Sữa bò nguyên chất', 'Ngăn mát tủ lạnh 2–6°C', '2026-11-15 20:30:00', 23, 15, 0, 6, 2, 'ACTIVE', '2026-11-13 07:30:00'),

-- San pham het han thu nghiem (3 = 0 + 0 + 0 + 3) -> Status: EXPIRED
(7, 1, 1, 'Bánh Mousse Dâu Tây Pháp Mini', 55000.00, 25000.00, TRUE, FALSE, 0.25, 'Sữa, Gelatin, Dâu tây', 'Ngăn mát 2–6°C', '2026-11-12 21:00:00', 3, 0, 0, 0, 3, 'EXPIRED', '2026-11-12 08:00:00'),

-- San pham thu hoi vi ly do an toan (4 = 0 + 0 + 0 + 4) -> Status: RECALLED
(8, 3, 2, 'Sushi Cá Hồi Na-uy Tươi Cận Giờ', 130000.00, 65000.00, FALSE, FALSE, 0.40, 'Hải sản cá hồi, Đậu nành', 'Bảo quản mát 2–4°C', '2026-11-13 20:00:00', 4, 0, 0, 0, 4, 'RECALLED', '2026-11-13 10:00:00'),

-- Store 1: Tous Les Jours Quy Nhon (8 = 6 + 0 + 2 + 0) — Suat Giai cuu 0d cong dong ngay canh DH Quy Nhon
(9, 1, 1, 'Bánh Mì Ngọt Cuối Ca — Giải cứu 0đ Cộng đồng', 30000.00, 0.00, TRUE, TRUE, 0.30, 'Bột mì, Sữa, Trứng', 'Nhiệt độ phòng (25°C)', '2026-11-20 20:45:00', 8, 6, 0, 2, 0, 'ACTIVE', '2026-11-13 14:00:00');

-- -----------------------------------------------------------------------------
-- 5. SEED PICKUP_SLOTS (Khung gio nhan hang tai quay store o TP. Quy Nhon)
-- -----------------------------------------------------------------------------
INSERT INTO pickup_slots (id, store_id, slot_date, slot_start, slot_end, max_orders, current_orders) VALUES
-- Store 1: Tous Les Jours Quy Nhon (Slot #1 dang co 2 don PENDING: Order #1 & Order #2)
(1, 1, '2026-11-20', '2026-11-20 18:00:00', '2026-11-20 19:30:00', 10, 2),
(2, 1, '2026-11-20', '2026-11-20 19:30:00', '2026-11-20 20:45:00', 10, 0),

-- Store 2: Genshai KDT Vung Chua (GO! Quy Nhon)
(3, 2, '2026-11-20', '2026-11-20 17:30:00', '2026-11-20 19:00:00', 8, 0),
(4, 2, '2026-11-20', '2026-11-20 19:00:00', '2026-11-20 20:30:00', 8, 0),

-- Store 3: Annam Deli Xuan Dieu Quy Nhon
(5, 3, '2026-11-20', '2026-11-20 18:30:00', '2026-11-20 20:00:00', 12, 0),

-- Store 4: Dalat Mart Phan Boi Chau Quy Nhon
(6, 4, '2026-11-20', '2026-11-20 17:00:00', '2026-11-20 18:30:00', 15, 0),
(7, 4, '2026-11-20', '2026-11-20 18:30:00', '2026-11-20 20:00:00', 15, 0);

-- -----------------------------------------------------------------------------
-- 6. SEED ORDERS (Don dat giu QR, snapshot tai chinh & chi so moi truong)
-- -----------------------------------------------------------------------------
INSERT INTO orders (
    id, order_code, customer_id, store_id, product_id, pickup_slot_id, 
    quantity, unit_price, total_amount, order_saved_kg, qr_token_hash, 
    expires_at, order_status, payment_status, cancel_reason, created_at, completed_at
) VALUES
-- Don 1: PENDING - Khach hang Van Thanh Tra dat 2 Banh mi Baguette
(1, 'ORD-26112001', 6, 1, 1, 1, 2, 15000.00, 30000.00, 0.70, 
 'a1b2c3d4e5f67890123456789abcdef0123456789abcdef0123456789abcdef1', 
 '2026-11-20 19:45:00', 'PENDING', 'UNPAID', NULL, '2026-11-20 15:30:00', NULL),

-- Don 2: PENDING - Khach hang Nguyen Thi Mai Lan dat 1 Banh mi Baguette
(2, 'ORD-26112002', 7, 1, 1, 1, 1, 15000.00, 15000.00, 0.35, 
 'b2c3d4e5f6a17890123456789abcdef0123456789abcdef0123456789abcdef2', 
 '2026-11-20 19:45:00', 'PENDING', 'UNPAID', NULL, '2026-11-20 16:00:00', NULL),

-- Don 3: COMPLETED - Khach hang Hoang Quoc Hung dat 2 Croissant (Da quet QR & tra COD)
(3, 'ORD-26112003', 8, 1, 2, 2, 2, 20000.00, 40000.00, 0.40, 
 'c3d4e5f6a1b27890123456789abcdef0123456789abcdef0123456789abcdef3', 
 '2026-11-20 21:00:00', 'COMPLETED', 'PAID_AT_STORE', NULL, '2026-11-20 17:00:00', '2026-11-20 19:45:12'),

-- Don 4: COMPLETED - Khach hang Van Thanh Tra dat 1 Com Ga Teriyaki (Da quet QR)
(4, 'ORD-26112004', 6, 2, 3, 3, 1, 35000.00, 35000.00, 0.50, 
 'd4e5f6a1b2c37890123456789abcdef0123456789abcdef0123456789abcdef4', 
 '2026-11-20 19:15:00', 'COMPLETED', 'PAID_AT_STORE', NULL, '2026-11-20 14:00:00', '2026-11-20 18:10:45'),

-- Don 5: CANCELLED_BY_CUSTOMER - Khach hang Mai Lan huy dung han (> 30 phut truoc slot) — Suat 0d Product #4
(5, 'ORD-26112005', 7, 2, 4, 4, 1, 0.00, 0.00, 0.35, 
 'e5f6a1b2c3d47890123456789abcdef0123456789abcdef0123456789abcdef5', 
 '2026-11-20 20:45:00', 'CANCELLED_BY_CUSTOMER', 'VOIDED', 'Khách có lịch công tác đột xuất', '2026-11-20 16:30:00', NULL),

-- Don 6: CANCELLED_LATE - Khach hang Tran Thao Vy huy sat gio (< 30 phut truoc slot) -> Bi ghi nhan phat
(6, 'ORD-26112006', 9, 3, 5, 5, 2, 45000.00, 90000.00, 2.00, 
 'f6a1b2c3d4e57890123456789abcdef0123456789abcdef0123456789abcdef6', 
 '2026-11-20 20:15:00', 'CANCELLED_LATE', 'VOIDED', 'Hủy sát giờ hẹn lấy hàng', '2026-11-20 18:00:00', NULL),

-- Don 7: EXPIRED - Khach hang Dang Anh Tuan khong den nhan (No-Show) -> Worker quet ghi phat
(7, 'ORD-26111307', 10, 1, 2, 2, 1, 20000.00, 20000.00, 0.20, 
 '123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef7', 
 '2026-11-13 21:00:00', 'EXPIRED', 'VOIDED', 'Quá hạn 15 phút sau khung giờ hẹn không đến nhận', '2026-11-13 18:30:00', NULL),

-- Don 8: CANCELLED_BY_SAFETY - San pham bi thu hoi vi su co ATVSTP -> Khach khong co loi
(8, 'ORD-26111308', 8, 3, 8, 5, 2, 65000.00, 130000.00, 0.80, 
 '23456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef8', 
 '2026-11-13 20:15:00', 'CANCELLED_BY_SAFETY', 'VOIDED', 'Thu hồi lô sushi để đảm bảo an toàn thực phẩm', '2026-11-13 11:00:00', NULL);

-- -----------------------------------------------------------------------------
-- 7. SEED PENALTY_LOGS (Nhat ky xu phat vi pham No-Show / Huy muon - Idempotent)
-- UNIQUE(order_id) dam bao moi don chi xu phat dung 1 lan
-- -----------------------------------------------------------------------------
INSERT INTO penalty_logs (id, order_id, customer_id, violation_type, status, created_at, waived_at, waived_by, waived_reason) VALUES
-- Vi pham do huy muon cua Don 6 (Customer 9)
(1, 6, 9, 'LATE_CANCEL', 'ACTIVE', '2026-11-20 18:25:00', NULL, NULL, NULL),

-- Vi pham do No-Show cua Don 7 (Customer 10 - Tuan da bi tich luy 3 loi va bi khoa dat giu)
(2, 7, 10, 'NO_SHOW', 'ACTIVE', '2026-11-13 21:01:00', NULL, NULL, NULL);

-- -----------------------------------------------------------------------------
-- 8. SEED REVIEWS (Danh gia thuc te cua khach hang cho don hoan tat COMPLETED)
-- UNIQUE(order_id) dam bao 1 don COMPLETED chi viet 1 danh gia
-- -----------------------------------------------------------------------------
INSERT INTO reviews (id, order_id, customer_id, store_id, rating, comment, status, created_at) VALUES
-- Danh gia cho Don 3 (Banh croissant tai Tous Les Jours Quy Nhon)
(1, 3, 8, 1, 5, 'Bánh rất thơm ngon, lớp vỏ vẫn giòn xốp. Nhân viên cửa hàng tại Quy Nhơn đối chiếu vé QR rất nhanh gọn và niềm nở. Ủng hộ chương trình chống lãng phí!', 'VISIBLE', '2026-11-20 20:05:00'),

-- Danh gia cho Don 4 (Com ga Teriyaki tai Genshai Quy Nhon)
(2, 4, 6, 2, 4, 'Suất cơm gà còn ấm nóng, thịt gà mềm và nước sốt vừa vặn. Rất tiết kiệm cho bữa tối sau giờ học, hành động nhỏ giảm thiểu rác thải thực phẩm.', 'VISIBLE', '2026-11-20 18:35:00');

-- =============================================================================
-- KET THUC KICH BAN DDL & SEED DATA
-- Kiem tra trang thai toan ven cac bang:
-- SELECT 'SCHEMA & SEED COMPLETED SUCCESSFULLY' AS status;
-- =============================================================================
