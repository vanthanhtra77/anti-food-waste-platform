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
    discount_price DECIMAL(10, 2) NOT NULL COMMENT 'Gia ban thanh ly giai cuu can han (price_discounted)',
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
        
    -- Rang buoc gia ban va khoi luong
    CONSTRAINT chk_products_original_price CHECK (original_price > 0),
    CONSTRAINT chk_products_discount_price CHECK (discount_price > 0 AND discount_price < original_price),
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
    current_orders INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'So don hang PENDING hien tai dang chiem slot',
    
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
        
    -- Rang buoc kiem tra
    CONSTRAINT chk_orders_quantity CHECK (quantity >= 1 AND quantity <= 5),
    CONSTRAINT chk_orders_unit_price CHECK (unit_price > 0),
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
    CONSTRAINT uq_penalties_order UNIQUE (order_id),
    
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
    CONSTRAINT uq_reviews_order UNIQUE (order_id),
    
    -- Chi muc toi uu hoa
    INDEX idx_reviews_store_rating (store_id, rating),
    INDEX idx_reviews_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bang danh gia chat luong don hang';


-- =============================================================================
-- PHAN II: DU LIEU MAU KHOI TAO THUC TE (REALISTIC PRODUCTION SEED DATA)
-- Du lieu chuan bi cho TP. Ho Chi Minh: Toa do GPS quan 1, Binh Thanh, Phu Nhuan
-- Mat khau mau: "Password@123" (Bcrypt hash: $2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SEED USERS (Admin, Merchants, Customers)
-- -----------------------------------------------------------------------------
INSERT INTO users (id, email, password_hash, full_name, phone, role, penalty_until, status, created_at) VALUES
-- Quan tri vien (ADMIN)
(1, 'admin@antifoodwaste.vn', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Nguyen Van Quan Tri', '0901000001', 'ADMIN', NULL, 'ACTIVE', '2026-10-01 08:00:00'),

-- Dai dien chu cua hang (MERCHANT)
(2, 'owner.touslesjours@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Tran Minh Bakery', '0903111222', 'MERCHANT', NULL, 'ACTIVE', '2026-10-02 09:00:00'),
(3, 'owner.genshai@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Le Thi Thu Ha', '0903333444', 'MERCHANT', NULL, 'ACTIVE', '2026-10-03 10:00:00'),
(4, 'owner.annamec@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Pham Quoc Bao', '0903555666', 'MERCHANT', NULL, 'ACTIVE', '2026-10-04 11:00:00'),
(5, 'owner.dalatdeli@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Vo Hoang Nam', '0903777888', 'MERCHANT', NULL, 'ACTIVE', '2026-10-05 14:00:00'),

-- Khach hang tieu dung (CUSTOMER)
(6, 'customer.tra@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Van Thanh Tra', '0912123456', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-10 08:30:00'),
(7, 'customer.lan@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Nguyen Thi Mai Lan', '0912654321', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-11 09:15:00'),
(8, 'customer.hung@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Hoang Quoc Hung', '0918778899', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-12 11:20:00'),
(9, 'customer.vy@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Tran Thao Vy', '0918112233', 'CUSTOMER', NULL, 'ACTIVE', '2026-10-13 14:45:00'),
(10, 'customer.tuan@gmail.com', '$2a$10$7EqJtq98hPqEX7fNZaFWoO3i/7H7iW9Xw3f8Z9qjX1I5W2F9Q3Bte', 'Dang Anh Tuan', '0918445566', 'CUSTOMER', '2026-11-20 22:00:00', 'ACTIVE', '2026-10-14 16:10:00');

-- -----------------------------------------------------------------------------
-- 2. SEED STORES (Cua hang tai trung tam TP.HCM voi toa do GPS chuan)
-- -----------------------------------------------------------------------------
INSERT INTO stores (id, owner_user_id, store_name, address, latitude, longitude, open_time, close_time, cut_off_minutes, approval_status, license_url, created_at) VALUES
(1, 2, 'Tous Les Jours - Chi nhanh Le Thanh Ton', '180 Le Thanh Ton, Phuong Ben Thanh, Quan 1, TP.HCM', 10.77258300, 106.69802800, '06:30:00', '21:30:00', 45, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/touslesjours_q1.pdf', '2026-10-02 09:30:00'),
(2, 3, 'Genshai Supermarket - Landmark 81', 'Shophouse L1-08, Landmark 81, 720A Dien Bien Phu, Binh Thanh, TP.HCM', 10.79512300, 106.72191200, '07:00:00', '22:00:00', 45, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/genshai_l81.pdf', '2026-10-03 10:30:00'),
(3, 4, 'Annam Gourmet Deli - Hai Ba Trung', '16 Hai Ba Trung, Phuong Ben Nghe, Quan 1, TP.HCM', 10.77689000, 106.70345000, '07:30:00', '21:00:00', 60, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/annamec_q1.pdf', '2026-10-04 11:30:00'),
(4, 5, 'Dalat Mart - Tuoi Moi Moi Ngay', '45 Phan Xich Long, Phuong 2, Quan Phu Nhuan, TP.HCM', 10.79634000, 106.68912000, '06:00:00', '21:00:00', 30, 'APPROVED', 'https://storage.antifoodwaste.vn/licenses/dalatmart_pn.pdf', '2026-10-05 14:30:00');

-- -----------------------------------------------------------------------------
-- 3. SEED CATEGORIES (Danh muc nganh hang)
-- -----------------------------------------------------------------------------
INSERT INTO categories (id, name, description, is_active, created_at) VALUES
(1, 'Banh mi & Banh ngot', 'Cac loai banh mi nuong trong ngay, banh sandwich, croissant, mousse can tieu thu truoc dem', TRUE, '2026-10-01 08:30:00'),
(2, 'Mon an che bien san', 'Suat com hop van phong, salad rau tron, sushi, mi xao tieu dung trong ngay', TRUE, '2026-10-01 08:30:00'),
(3, 'Trai cay & Rau cu tuoi', 'Trai cay nhap khau chin cay, rau cu huu co can giai cuu trong 24-48 gio', TRUE, '2026-10-01 08:30:00'),
(4, 'Sua & San pham bo sua', 'Sua tuoi thanh trung, sua chua, pho mai can date 1-3 ngay', TRUE, '2026-10-01 08:30:00'),
(5, 'Do uong & Nuoc ep', 'Nuoc ep trai cay tuoi nguyen chat, tra sua dong chai can su dung trong ngay', TRUE, '2026-10-01 08:30:00');

-- -----------------------------------------------------------------------------
-- 4. SEED PRODUCTS (San pham voi phuong trinh bao toan kho BR-03 tuyet doi)
-- initial_stock = available_stock + reserved_stock + sold_stock + expired_unsold_stock
-- discount_price < original_price (price_discounted < price_original)
-- -----------------------------------------------------------------------------
INSERT INTO products (
    id, store_id, category_id, name, original_price, discount_price, 
    unit_weight_kg, allergen_info, storage_condition, expiry_time, 
    initial_stock, available_stock, reserved_stock, sold_stock, expired_unsold_stock, 
    status, created_at
) VALUES
-- Store 1: Tous Les Jours (20 = 12 + 3 + 4 + 1)
(1, 1, 1, 'Banh mi Baguette Artisan Phap (Nuong trong ngay)', 35000.00, 15000.00, 0.35, 'Bot mi, Men banh mi', 'Nhiet do phong (25C)', '2026-11-20 21:00:00', 20, 12, 3, 4, 1, 'ACTIVE', '2026-11-13 08:00:00'),

-- Store 1: Tous Les Jours (15 = 8 + 2 + 5 + 0)
(2, 1, 1, 'Croissant Bo Phap Can Gio', 45000.00, 20000.00, 0.20, 'Sua, Bo, Trung, Bot mi', 'Nhiet do phong (25C)', '2026-11-20 21:00:00', 15, 8, 2, 5, 0, 'ACTIVE', '2026-11-13 08:00:00'),

-- Store 2: Genshai (10 = 4 + 2 + 3 + 1)
(3, 2, 2, 'Com Ga Teriyaki Thuong Hang (Che bien buoi trua)', 75000.00, 35000.00, 0.50, 'Dau nanh, Me', 'Giu am hoac ham nong truoc khi an', '2026-11-20 21:30:00', 10, 4, 2, 3, 1, 'ACTIVE', '2026-11-13 11:00:00'),

-- Store 2: Genshai (8 = 5 + 0 + 2 + 1)
(4, 2, 2, 'Hop Salad Uc Ga Sot Me Rang', 60000.00, 28000.00, 0.35, 'Me rang, Trung ga', 'Ngan mat tu lanh 2-8C', '2026-11-20 21:30:00', 8, 5, 0, 2, 1, 'ACTIVE', '2026-11-13 11:30:00'),

-- Store 3: Annam Gourmet (12 = 6 + 2 + 4 + 0)
(5, 3, 3, 'Combo Tao Envy New Zealand Can Date (Tui 1kg)', 110000.00, 45000.00, 1.00, 'Khong co', 'Bao quan mat 4-10C', '2026-11-21 20:00:00', 12, 6, 2, 4, 0, 'ACTIVE', '2026-11-13 09:00:00'),

-- Store 4: Dalat Mart (25 = 15 + 2 + 6 + 2)
(6, 4, 4, 'Sua Tuoi Thanh Trung DalatMilk 950ml Can Han 2 Ngay', 48000.00, 22000.00, 0.95, 'Sua bo nguyen chat', 'Ngan mat tu lanh 2-6C', '2026-11-15 20:30:00', 25, 15, 2, 6, 2, 'ACTIVE', '2026-11-13 07:30:00'),

-- San pham het han thu nghiem (10 = 0 + 0 + 7 + 3) -> Status: EXPIRED
(7, 1, 1, 'Banh Mousse Dau Tay Phap Mini', 55000.00, 25000.00, 0.25, 'Sua, Gelatin, Dau tay', 'Ngan mat 2-6C', '2026-11-12 21:00:00', 10, 0, 0, 7, 3, 'EXPIRED', '2026-11-12 08:00:00'),

-- San pham thu hoi vi ly do an toan (14 = 0 + 0 + 10 + 4) -> Status: RECALLED
(8, 3, 2, 'Sushi Ca Hoi Na-uy Tuoi Can Gio', 130000.00, 65000.00, 0.40, 'Hai san ca hoi, Dau nanh', 'Bao quan mat 2-4C', '2026-11-13 20:00:00', 14, 0, 0, 10, 4, 'RECALLED', '2026-11-13 10:00:00');

-- -----------------------------------------------------------------------------
-- 5. SEED PICKUP_SLOTS (Khung gio nhan hang tai quay store)
-- -----------------------------------------------------------------------------
INSERT INTO pickup_slots (id, store_id, slot_date, slot_start, slot_end, max_orders, current_orders) VALUES
-- Store 1: Tous Les Jours (Slot hom nay 2026-11-20)
(1, 1, '2026-11-20', '2026-11-20 18:00:00', '2026-11-20 19:30:00', 10, 3),
(2, 1, '2026-11-20', '2026-11-20 19:30:00', '2026-11-20 20:45:00', 10, 2),

-- Store 2: Genshai Landmark 81
(3, 2, '2026-11-20', '2026-11-20 17:30:00', '2026-11-20 19:00:00', 8, 2),
(4, 2, '2026-11-20', '2026-11-20 19:00:00', '2026-11-20 20:30:00', 8, 0),

-- Store 3: Annam Gourmet Hai Ba Trung
(5, 3, '2026-11-20', '2026-11-20 18:30:00', '2026-11-20 20:00:00', 12, 2),

-- Store 4: Dalat Mart Phan Xich Long
(6, 4, '2026-11-20', '2026-11-20 17:00:00', '2026-11-20 18:30:00', 15, 2),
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

-- Don 5: CANCELLED_BY_CUSTOMER - Khach hang Mai Lan huy dung han (> 30 phut truoc slot)
(5, 'ORD-26112005', 7, 2, 4, 4, 1, 28000.00, 28000.00, 0.35, 
 'e5f6a1b2c3d47890123456789abcdef0123456789abcdef0123456789abcdef5', 
 '2026-11-20 20:45:00', 'CANCELLED_BY_CUSTOMER', 'VOIDED', 'Khach co lich cong tac dot xuat', '2026-11-20 16:30:00', NULL),

-- Don 6: CANCELLED_LATE - Khach hang Tran Thao Vy huy sat gio (< 30 phut truoc slot) -> Bi ghi nhan phat
(6, 'ORD-26112006', 9, 3, 5, 5, 2, 45000.00, 90000.00, 2.00, 
 'f6a1b2c3d4e57890123456789abcdef0123456789abcdef0123456789abcdef6', 
 '2026-11-20 20:15:00', 'CANCELLED_LATE', 'VOIDED', 'Huy sat gio hen lay hang', '2026-11-20 18:00:00', NULL),

-- Don 7: EXPIRED - Khach hang Dang Anh Tuan khong den nhan (No-Show) -> Worker quet ghi phat
(7, 'ORD-26111307', 10, 1, 2, 2, 1, 20000.00, 20000.00, 0.20, 
 '123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef7', 
 '2026-11-13 21:00:00', 'EXPIRED', 'VOIDED', 'Worker quet qua han 15 phut khong check-in', '2026-11-13 18:30:00', NULL),

-- Don 8: CANCELLED_BY_SAFETY - San pham bi thu hoi vi su co ATVSTP -> Khach khong co loi
(8, 'ORD-26111308', 8, 3, 8, 5, 2, 65000.00, 130000.00, 0.80, 
 '23456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef8', 
 '2026-11-13 20:15:00', 'CANCELLED_BY_SAFETY', 'VOIDED', 'Thu hoi lo sushi do canh bao nhiem khuan bao quan', '2026-11-13 11:00:00', NULL);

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
-- Danh gia cho Don 3 (Banh croissant tai Tous Les Jours)
(1, 3, 8, 1, 5, 'Banh rat thom ngon, lop vo van gion xop. Nhan vien cua hang huong dan doi chieu ve QR rat nhanh gon va niem no. Ung ho chuong trinh chong lang phi!', 'VISIBLE', '2026-11-20 20:05:00'),

-- Danh gia cho Don 4 (Com ga Teriyaki tai Genshai)
(2, 4, 6, 2, 4, 'Suat com ga con am nong, thit ga mem va nuoc sot vua van. Rat tiet kiem cho bua toi sau gio lam, hanh dong nho giam thieu rac thai thuc pham.', 'VISIBLE', '2026-11-20 18:35:00');

-- =============================================================================
-- KET THUC KICH BAN DDL & SEED DATA
-- Kiem tra trang thai toan ven cac bang:
-- SELECT 'SCHEMA & SEED COMPLETED SUCCESSFULLY' AS status;
-- =============================================================================
