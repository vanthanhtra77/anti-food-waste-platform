import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  Compass,
  Leaf,
  Lock,
  MapPin,
  Navigation,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Utensils,
} from 'lucide-react';
import { discoveryApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useServerClock } from '../hooks/useServerClock';
import CountdownBadge from '../components/CountdownBadge';
import ReservationModal from '../components/customer/ReservationModal';
import QrTicketModal from '../components/customer/QrTicketModal';
import CancelOrderModal from '../components/customer/CancelOrderModal';
import {
  formatCurrency,
  formatDateTimeVN,
  formatDistance,
  formatWeightKg,
  getProductImage,
} from '../utils/format';

const LOCATION_PRESETS = [
  { id: 'q1', label: 'Quận 1 · Lê Thánh Tôn', lat: 10.7726, lng: 106.698 },
  { id: 'bt', label: 'Bình Thạnh · Landmark 81', lat: 10.7951, lng: 106.7219 },
  { id: 'pn', label: 'Phú Nhuận · Phan Xích Long', lat: 10.7963, lng: 106.6891 },
];

const RADIUS_OPTIONS = [1, 3, 5, 10];

export default function DiscoveryPage() {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { nowMs } = useServerClock();

  const [location, setLocation] = useState(LOCATION_PRESETS[0]);
  const [locatingGps, setLocatingGps] = useState(false);
  const [radius, setRadius] = useState(5);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState('expiry');

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  const [reservingProduct, setReservingProduct] = useState(null);
  const [activeTicket, setActiveTicket] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(null);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Fetch active categories
  useEffect(() => {
    let active = true;
    discoveryApi
      .getCategories()
      .then((items) => {
        if (active) setCategories(items);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await discoveryApi.getNearbyProducts({
        lat: location.lat,
        lng: location.lng,
        radius,
        category_id: selectedCategory || undefined,
        search: debouncedSearch || undefined,
        sort,
      });
      setProducts(res.items || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [location, radius, selectedCategory, debouncedSearch, sort, toast]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      toast.warning('Trình duyệt không hỗ trợ GPS. Hãy chọn khu vực TP.HCM có sẵn.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({
          id: 'gps',
          label: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setLocatingGps(false);
        toast.success('Đã cập nhật tọa độ GPS hiện tại của bạn!');
      },
      () => {
        setLocatingGps(false);
        toast.warning('Không thể lấy quyền GPS trình duyệt. Đang dùng tọa độ khu vực TP.HCM.');
      },
      { timeout: 6000 }
    );
  };

  const handleClickReserve = (product) => {
    if (!isAuthenticated) {
      toast.info('Vui lòng đăng nhập tài khoản Khách hàng để đặt giữ suất ăn.');
      navigate('/login');
      return;
    }
    if (user?.role !== 'CUSTOMER') {
      toast.warning(
        `Bạn đang đăng nhập bằng vai trò ${user.role}. Vui lòng dùng tài khoản CUSTOMER để đặt giữ món.`
      );
      return;
    }
    setReservingProduct(product);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Locked Customer Banner (BR-06) */}
      {user?.role === 'CUSTOMER' && user?.is_locked && (
        <div className="flex flex-col gap-3 rounded-2xl border border-crimson-300 bg-crimson-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-crimson-600" />
            <div className="text-xs text-crimson-900">
              <p className="text-sm font-extrabold text-crimson-700">
                Tài khoản của bạn đang bị tạm khóa đặt giữ (Chế tài BR-06)
              </p>
              <p className="mt-0.5">
                Bạn hiện có <strong>{user.active_violations_30d}/3 lỗi</strong> vi phạm trong 30
                ngày qua. Quyền đặt giữ mở lại vào{' '}
                <strong>{formatDateTimeVN(user.penalty_until)}</strong> (hoặc khi Admin miễn giảm
                phạt).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/orders')}
            className="shrink-0 rounded-xl bg-crimson-600 px-4 py-2 text-xs font-bold text-white hover:bg-crimson-700"
          >
            Xem đơn của tôi
          </button>
        </div>
      )}

      {/* Hero Eco Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-eco-800 via-eco-700 to-emerald-600 p-6 text-white shadow-lg sm:p-8">
        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs font-bold text-emerald-100">
              <Leaf className="h-3.5 w-3.5" />
              <span>Nền tảng Giải cứu Thực phẩm Cận ngày · TP. Hồ Chí Minh</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
              Săn món ngon cận giờ — Tiết kiệm đến 70% & Giảm rác thải thực phẩm
            </h1>
            <p className="text-sm leading-relaxed text-emerald-100/90">
              Đặt giữ món tươi ngon còn hạn sử dụng trước giờ chốt đơn (cut-off), tự đến quầy nhận
              hàng với vé QR ký số HMAC-SHA256 và thanh toán tiền mặt COD trực tiếp.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-white/15 bg-white/10 p-4 text-center backdrop-blur-sm shrink-0">
            <div>
              <div className="text-xl font-black text-amber-300 tabular-nums">
                {products.length}
              </div>
              <div className="text-[11px] font-medium text-emerald-100">Món quanh bạn</div>
            </div>
            <div className="border-x border-white/15 px-3">
              <div className="text-xl font-black text-amber-300">
                {user?.role === 'CUSTOMER' ? `${user.active_pending_orders ?? 0}/2` : 'Tối đa 2'}
              </div>
              <div className="text-[11px] font-medium text-emerald-100">Đơn PENDING</div>
            </div>
            <div>
              <div className="text-xl font-black text-amber-300">100% COD</div>
              <div className="text-[11px] font-medium text-emerald-100">Tại quầy POS</div>
            </div>
          </div>
        </div>
        <Leaf className="pointer-events-none absolute -bottom-8 -right-8 h-48 w-48 text-white/10" />
      </section>

      {/* GPS Location & Filter Control Bar */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 space-y-4">
        {/* Row 1: GPS Location Presets + Geolocation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
              <MapPin className="h-4 w-4 text-eco-700" />
              <span>Vị trí GPS:</span>
            </div>
            {LOCATION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setLocation(preset)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  location.id === preset.id
                    ? 'bg-eco-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              disabled={locatingGps}
              onClick={handleUseBrowserGps}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                location.id === 'gps'
                  ? 'border-eco-600 bg-eco-50 text-eco-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Navigation className="h-3.5 w-3.5 text-eco-600" />
              <span>{locatingGps ? 'Đang định vị...' : 'Dùng GPS thiết bị'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
              <Compass className="h-3.5 w-3.5" />
              Bán kính:
            </span>
            {RADIUS_OPTIONS.map((km) => (
              <button
                key={km}
                type="button"
                onClick={() => setRadius(km)}
                className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                  radius === km
                    ? 'bg-urgent-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {km}km
              </button>
            ))}
          </div>
        </div>

        {/* Row 2: Search + Sort + Refresh */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm bánh mì Baguette, Croissant, cơm gà, salad, tên cửa hàng..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-800 placeholder-slate-400 focus:border-eco-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-eco-500/20"
            />
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex items-center">
              <ArrowUpDown className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-8 text-xs font-bold text-slate-700 focus:border-eco-600 focus:bg-white focus:outline-none"
              >
                <option value="expiry">Sắp xếp: Gần hết hạn nhất</option>
                <option value="distance">Sắp xếp: Gần tôi nhất</option>
                <option value="price">Sắp xếp: Giá thấp nhất</option>
              </select>
            </div>

            <button
              type="button"
              onClick={fetchProducts}
              title="Làm mới danh sách"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-600 transition hover:bg-slate-100 hover:text-eco-700"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Row 3: Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('')}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              selectedCategory === ''
                ? 'bg-eco-700 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            Tất cả danh mục
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(String(cat.id))}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                String(selectedCategory) === String(cat.id)
                  ? 'bg-eco-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {cat.name}
              {(cat.active_product_count ?? cat.product_count) !== null &&
                (cat.active_product_count ?? cat.product_count) !== undefined && (
                  <span className="ml-1.5 opacity-75">
                    ({cat.active_product_count ?? cat.product_count})
                  </span>
                )}
            </button>
          ))}
        </div>
      </section>

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Thực phẩm đang cần giải cứu gần bạn
          </h2>
          <p className="text-xs text-slate-500">
            Vị trí: <strong>{location.label}</strong> · Bán kính <strong>{radius}km</strong> · Đồng
            hồ đếm ngược đồng bộ theo giờ máy chủ
          </p>
        </div>
        <span className="rounded-full bg-eco-50 px-3 py-1 text-xs font-bold text-eco-800 border border-eco-200">
          Tìm thấy {products.length} món khả dụng
        </span>
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-4 space-y-3 animate-pulse"
            >
              <div className="h-44 rounded-2xl bg-slate-200" />
              <div className="h-4 w-2/3 rounded bg-slate-200" />
              <div className="h-5 w-full rounded bg-slate-200" />
              <div className="h-10 w-full rounded-xl bg-slate-200" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white py-16 px-6 text-center shadow-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-eco-50 text-eco-700">
            <Utensils className="h-8 w-8" />
          </div>
          <h3 className="mt-4 text-base font-extrabold text-slate-900">
            Không có món cận hạn nào trong bán kính {radius}km
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
            Tuyệt vời! Hiện không có thực phẩm nào sắp lãng phí ở khu vực này, hoặc cửa hàng đã qua
            giờ chốt đơn (cut-off). Hãy thử mở rộng bán kính lên 10km hoặc bỏ bộ lọc.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {radius < 10 && (
              <button
                type="button"
                onClick={() => setRadius(10)}
                className="rounded-xl bg-eco-700 px-4 py-2 text-xs font-bold text-white hover:bg-eco-800"
              >
                Mở rộng bán kính 10km
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('');
                setSearchInput('');
                setRadius(10);
              }}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Xóa bộ lọc
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((item) => {
            const slotsCount = item.pickup_slots?.length || 0;
            return (
              <article
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
              >
                {/* Image & Overlays */}
                <div className="relative h-44 overflow-hidden bg-slate-100">
                  <img
                    src={getProductImage(item)}
                    alt={item.name}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    loading="lazy"
                  />
                  {/* Discount Badge */}
                  <div className="absolute left-3 top-3 rounded-xl bg-crimson-600 px-2.5 py-1 text-xs font-black text-white shadow-md">
                    -{item.discount_percent}%
                  </div>

                  {/* Distance Pill */}
                  {item.distance_km !== null && item.distance_km !== undefined && (
                    <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-xl bg-slate-900/75 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
                      <MapPin className="h-3 w-3 text-emerald-400" />
                      <span>{formatDistance(item.distance_km)}</span>
                    </div>
                  )}

                  {/* Stock Left */}
                  <div className="absolute bottom-2.5 left-3 inline-flex items-center gap-1 rounded-lg bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-slate-800 shadow-sm">
                    <Package className="h-3.5 w-3.5 text-eco-600" />
                    <span>Còn {item.available_stock} suất</span>
                  </div>

                  {/* Weight */}
                  <div className="absolute bottom-2.5 right-3 rounded-lg bg-eco-800/90 px-2 py-1 text-[10px] font-bold text-emerald-100">
                    {formatWeightKg(item.unit_weight_kg)}
                  </div>
                </div>

                {/* Card Content */}
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex min-w-0 items-center gap-1 font-bold text-slate-600">
                        <Store className="h-3.5 w-3.5 shrink-0 text-eco-600" />
                        <span className="truncate">{item.store_name}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                        {item.category_name}
                      </span>
                    </div>

                    <h3 className="line-clamp-2 min-h-[40px] text-sm font-extrabold leading-snug text-slate-900 transition-colors group-hover:text-eco-700">
                      {item.name}
                    </h3>

                    {/* Real-time Server-Synced Countdown */}
                    <div>
                      <CountdownBadge expiryTime={item.expiry_time} nowMs={nowMs} />
                    </div>

                    {/* Slots availability hint */}
                    <p className="text-[11px] text-slate-500">
                      {slotsCount > 0
                        ? `${slotsCount} khung giờ nhận hàng khả dụng hôm nay`
                        : 'Nhấn để xem khung giờ nhận hàng'}
                    </p>
                  </div>

                  {/* Price & Reserve Action */}
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <span className="text-lg font-black text-eco-700">
                          {formatCurrency(item.discount_price)}
                        </span>
                        <span className="ml-2 text-xs text-slate-400 line-through">
                          {formatCurrency(item.original_price)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold uppercase text-slate-400">COD</span>
                    </div>

                    <button
                      type="button"
                      disabled={item.available_stock <= 0}
                      onClick={() => handleClickReserve(item)}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-eco-700 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-eco-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      <ShoppingBag className="h-4 w-4" />
                      <span>{item.available_stock > 0 ? 'Đặt giữ giải cứu' : 'Đã hết suất'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 3-Step Reservation Modal */}
      {reservingProduct && (
        <ReservationModal
          product={reservingProduct}
          onClose={() => setReservingProduct(null)}
          onReserved={(result) => {
            setReservingProduct(null);
            setActiveTicket(result);
            fetchProducts();
          }}
        />
      )}

      {/* Live QR Ticket Modal */}
      {activeTicket && (
        <QrTicketModal
          ticket={activeTicket}
          onClose={() => setActiveTicket(null)}
          onRequestCancel={(order) => {
            setActiveTicket(null);
            setCancellingOrder(order);
          }}
        />
      )}

      {/* BR-05 Dynamic Cancellation Modal */}
      {cancellingOrder && (
        <CancelOrderModal
          order={cancellingOrder}
          onClose={() => setCancellingOrder(null)}
          onCancelled={() => {
            setCancellingOrder(null);
            fetchProducts();
          }}
        />
      )}
    </div>
  );
}
