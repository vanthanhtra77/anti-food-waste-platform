import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  Award,
  Cloud,
  Compass,
  Flame,
  Gift,
  HeartHandshake,
  Leaf,
  Lock,
  Map as MapIcon,
  MapPin,
  Navigation,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingDown,
  Utensils,
  X,
} from 'lucide-react';
import { discoveryApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useServerClock } from '../hooks/useServerClock';
import CountdownBadge from '../components/CountdownBadge';
import QuyNhonRescueMap from '../components/map/QuyNhonRescueMap';
import ReservationModal from '../components/customer/ReservationModal';
import QrTicketModal from '../components/customer/QrTicketModal';
import CancelOrderModal from '../components/customer/CancelOrderModal';
import {
  computeLiveRescuePricing,
  formatCurrency,
  formatDateTimeVN,
  formatDistance,
  formatRoleLabel,
  formatShortDuration,
  formatWeightKg,
  getProductImage,
  handleFoodImageError,
} from '../utils/format';

const LOCATION_PRESETS = [
  { id: 'qnu', label: 'ĐH Quy Nhơn · An Dương Vương', lat: 13.759, lng: 109.2185 },
  { id: 'ntt', label: 'Quảng trường Nguyễn Tất Thành', lat: 13.7667, lng: 109.2241 },
  { id: 'go', label: 'Khu GO! · Ghềnh Ráng', lat: 13.7538, lng: 109.2065 },
  { id: 'cholon', label: 'Chợ Lớn · Trần Hưng Đạo', lat: 13.7768, lng: 109.2289 },
];

const RADIUS_OPTIONS = [1, 3, 5, 10];

const RESCUE_MODES = [
  { id: 'all', label: 'Tất cả món cứu', icon: Utensils },
  { id: 'urgent', label: 'Giảm sâu cận giờ', icon: Flame },
  { id: 'free', label: 'Giải cứu 0đ cộng đồng', icon: Gift },
];

function isUrgentLiveItem(item) {
  return (
    !item.livePricing.is_free_rescue &&
    (item.livePricing.rescue_tier === 'URGENT_MARKDOWN' ||
      item.livePricing.rescue_tier === 'LAST_CHANCE')
  );
}

function matchesRescueMode(item, mode) {
  if (mode === 'free') return item.livePricing.is_free_rescue;
  if (mode === 'urgent') return isUrgentLiveItem(item);
  return true;
}

export default function DiscoveryPage() {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { nowMs } = useServerClock();

  const [location, setLocation] = useState(LOCATION_PRESETS[0]);
  const [locatingGps, setLocatingGps] = useState(false);
  const [radius, setRadius] = useState(5);
  const [rescueMode, setRescueMode] = useState('all');
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedStoreId, setSelectedStoreId] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sort, setSort] = useState('expiry');
  const [showMap, setShowMap] = useState(true);

  const [products, setProducts] = useState([]);
  const [nearestFallback, setNearestFallback] = useState([]);
  const [impactSummary, setImpactSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  const [reservingProduct, setReservingProduct] = useState(null);
  const [activeTicket, setActiveTicket] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(null);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Fetch active categories & community impact summary
  useEffect(() => {
    let active = true;
    discoveryApi
      .getCategories()
      .then((items) => {
        if (active) setCategories(items);
      })
      .catch(() => {});

    discoveryApi
      .getImpactSummary()
      .then((summary) => {
        if (active) setImpactSummary(summary);
      })
      .catch(() => {});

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
      setNearestFallback(res.nearest_fallback || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [location, radius, selectedCategory, debouncedSearch, sort, toast]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Sync active Quy Nhon map location & radius with EcoBot Assistant
  useEffect(() => {
    const payload = {
      lat: Number(location.lat),
      lng: Number(location.lng),
      radius: Number(radius),
      location_label: location.label || 'ĐH Quy Nhơn · An Dương Vương',
    };
    try {
      sessionStorage.setItem('ecorescue_map_location_v1', JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('ecorescue:location-changed', { detail: payload }));
  }, [location, radius]);

  const refreshImpact = useCallback(() => {
    discoveryApi
      .getImpactSummary()
      .then((summary) => setImpactSummary(summary))
      .catch(() => {});
  }, []);

  // Auto-refresh discovery list when an order is reserved/cancelled from EcoBot widget
  useEffect(() => {
    const handleOrderChanged = () => {
      fetchProducts();
      refreshImpact();
    };
    window.addEventListener('ecorescue:order-changed', handleOrderChanged);
    return () => window.removeEventListener('ecorescue:order-changed', handleOrderChanged);
  }, [fetchProducts, refreshImpact]);

  const allLiveItems = useMemo(
    () =>
      products.map((item) => ({
        ...item,
        livePricing: computeLiveRescuePricing(item, nowMs),
      })),
    [products, nowMs]
  );

  const rescueModeCounts = useMemo(
    () => ({
      all: allLiveItems.length,
      urgent: allLiveItems.filter(isUrgentLiveItem).length,
      free: allLiveItems.filter((p) => p.livePricing.is_free_rescue).length,
    }),
    [allLiveItems]
  );

  const modeFilteredProducts = useMemo(
    () => allLiveItems.filter((item) => matchesRescueMode(item, rescueMode)),
    [allLiveItems, rescueMode]
  );

  const displayedProducts = useMemo(() => {
    if (!selectedStoreId) return modeFilteredProducts;
    return modeFilteredProducts.filter((p) => Number(p.store_id) === Number(selectedStoreId));
  }, [modeFilteredProducts, selectedStoreId]);

  const selectedStoreName = useMemo(() => {
    if (!selectedStoreId) return '';
    const match = allLiveItems.find((p) => Number(p.store_id) === Number(selectedStoreId));
    return match?.store_name || 'Cửa hàng đã chọn';
  }, [allLiveItems, selectedStoreId]);

  const handleSelectPreset = (preset) => {
    setLocation(preset);
    setSelectedStoreId(null);
  };

  const handleSelectFallbackStore = useCallback(
    (store) => {
      setLocation({
        id: `store-${store.store_id}`,
        label: store.store_name,
        lat: Number(store.lat ?? store.latitude),
        lng: Number(store.lng ?? store.longitude),
      });
      setRadius(5);
      setRescueMode('all');
      setSelectedCategory('');
      setSearchInput('');
      setSelectedStoreId(null);
      toast.info(`Đã chuyển tâm bản đồ tới ${store.store_name} và đặt lại bộ lọc.`);
    },
    [toast]
  );

  const handleMapRelocate = useCallback(
    ({ lat, lng, label }) => {
      setLocation({
        id: 'map-custom',
        label: label || 'Điểm bạn chọn trên bản đồ',
        lat,
        lng,
      });
      setSelectedStoreId(null);
      toast.info(
        label
          ? `Đã chuyển vị trí tìm kiếm tới ${label}.`
          : 'Đã cập nhật điểm tìm kiếm theo vị trí bạn chọn trên bản đồ.'
      );
    },
    [toast]
  );

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      toast.warning(
        'Trình duyệt của bạn không hỗ trợ định vị GPS. Hãy chọn khu vực TP. Quy Nhơn hoặc nhấp trực tiếp trên bản đồ.'
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({
          id: 'gps',
          label: 'Vị trí GPS của bạn',
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setSelectedStoreId(null);
        setLocatingGps(false);
        toast.success('Đã cập nhật theo vị trí GPS hiện tại của bạn!');
      },
      (err) => {
        setLocatingGps(false);
        if (err?.code === 1) {
          toast.warning(
            'Bạn đã từ chối quyền truy cập vị trí. Hãy nhấp vào biểu tượng ổ khóa trên thanh địa chỉ trình duyệt để bật quyền Vị trí, hoặc chọn trực tiếp khu vực TP. Quy Nhơn.',
            'Chưa cấp quyền vị trí'
          );
        } else if (err?.code === 2) {
          toast.warning(
            'Thiết bị hiện không xác định được tín hiệu GPS. Vui lòng chọn khu vực TP. Quy Nhơn hoặc chấm trực tiếp lên bản đồ.',
            'Không tìm thấy tín hiệu GPS'
          );
        } else if (err?.code === 3) {
          toast.warning(
            'Yêu cầu định vị GPS quá thời gian chờ. Bạn có thể thử lại hoặc chọn nhanh điểm tại TP. Quy Nhơn.',
            'Hết thời gian định vị'
          );
        } else {
          toast.warning(
            'Không thể lấy vị trí từ thiết bị lúc này. Hệ thống đang giữ vị trí khu vực TP. Quy Nhơn.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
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
        `Bạn đang đăng nhập với vai trò ${formatRoleLabel(user.role)}. Vui lòng sử dụng tài khoản Khách hàng để đặt giữ suất ăn.`
      );
      return;
    }
    setReservingProduct(product);
  };

  const resetToQuyNhonCenter = () => {
    setLocation(LOCATION_PRESETS[0]);
    setRadius(5);
    setSelectedCategory('');
    setSelectedStoreId(null);
    setRescueMode('all');
    setSearchInput('');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Restricted Customer Banner */}
      {user?.role === 'CUSTOMER' && user?.is_locked && (
        <div className="flex flex-col gap-3 rounded-2xl border border-crimson-300 bg-crimson-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-crimson-600" />
            <div className="text-xs text-crimson-900">
              <p className="text-sm font-extrabold text-crimson-700">
                Tài khoản của bạn đang tạm hạn chế quyền đặt giữ
              </p>
              <p className="mt-0.5">
                Bạn đã ghi nhận <strong>{user.active_violations_30d}/3 lần</strong> hủy sát giờ hoặc
                không đến nhận trong 30 ngày qua. Quyền đặt giữ sẽ tự mở lại vào{' '}
                <strong>{formatDateTimeVN(user.penalty_until)}</strong>.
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

      {/* Hero Eco Impact Banner — TP. Quy Nhon */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-eco-900 via-eco-700 to-teal-700 p-6 text-white shadow-lg sm:p-8">
        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs font-bold text-emerald-100">
              <Leaf className="h-3.5 w-3.5 text-emerald-200" />
              <span>Nền tảng Giải cứu Thực phẩm Cận hạn · TP. Quy Nhơn</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
              Giải cứu món ngon cuối ngày — Tiết kiệm đến 80% & Chia sẻ 0đ cộng đồng
            </h1>
            <p className="text-sm leading-relaxed text-emerald-100/90">
              Đặt giữ bánh tươi, cơm hộp và thực phẩm sạch còn hạn tại các cửa hàng uy tín quanh TP.
              Quy Nhơn. Đến quầy xuất trình vé QR nhận nhanh — cùng giảm lãng phí thực phẩm mỗi
              ngày.
            </p>
          </div>

          {/* Live Community Impact Grid */}
          <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm shrink-0 sm:min-w-[330px]">
            <div className="rounded-xl bg-black/15 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100">
                <Leaf className="h-3.5 w-3.5 text-emerald-300" />
                <span>Thực phẩm đã cứu</span>
              </div>
              <div className="mt-1 text-lg font-black text-amber-300 tabular-nums">
                {impactSummary ? formatWeightKg(impactSummary.total_saved_kg) : '—'}
              </div>
            </div>

            <div className="rounded-xl bg-black/15 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100">
                <Cloud className="h-3.5 w-3.5 text-sky-200" />
                <span>CO₂e ngăn thải</span>
              </div>
              <div className="mt-1 text-lg font-black text-sky-200 tabular-nums">
                {impactSummary ? `${impactSummary.total_co2_prevented_kg.toFixed(1)} kg` : '—'}
              </div>
            </div>

            <div className="rounded-xl bg-black/15 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100">
                <Award className="h-3.5 w-3.5 text-lime-300" />
                <span>Tỷ lệ giải cứu thành công</span>
              </div>
              <div className="mt-1 text-lg font-black text-lime-300 tabular-nums">
                {impactSummary ? `${impactSummary.zero_waste_rate.toFixed(0)}%` : '—'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setRescueMode((m) => (m === 'free' ? 'all' : 'free'))}
              className="rounded-xl border border-emerald-300/30 bg-emerald-400/20 px-3.5 py-2.5 text-left transition hover:bg-emerald-400/30"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-100">
                <Gift className="h-3.5 w-3.5 text-emerald-200" />
                <span>Suất 0đ cộng đồng</span>
              </div>
              <div className="mt-1 text-lg font-black text-white tabular-nums">
                {impactSummary ? `${impactSummary.free_rescue_items} món` : '—'}
              </div>
            </button>
          </div>
        </div>
        <Leaf className="pointer-events-none absolute -bottom-8 -right-8 h-48 w-48 text-white/10" />
      </section>

      {/* Location, Radius, Search & Map Toggle Controls */}
      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 space-y-4">
        {/* Row 1: Quy Nhon Presets + GPS + Radius */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
              <MapPin className="h-4 w-4 text-eco-700" />
              <span>Khu vực Quy Nhơn:</span>
            </div>
            {LOCATION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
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
              <span>{locatingGps ? 'Đang định vị...' : 'Vị trí GPS của tôi'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                showMap
                  ? 'border-eco-600 bg-eco-50 text-eco-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>{showMap ? 'Ẩn bản đồ' : 'Hiện bản đồ Quy Nhơn'}</span>
            </button>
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
              placeholder="Tìm bánh mì, croissant, cơm gà, salad, sữa tươi hoặc tên cửa hàng tại Quy Nhơn..."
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
                <option value="price">Sắp xếp: Giá ưu đãi nhất</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                fetchProducts();
                refreshImpact();
              }}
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

      {/* Interactive Quy Nhon Rescue Map */}
      {showMap && (
        <QuyNhonRescueMap
          center={location}
          radiusKm={radius}
          products={modeFilteredProducts}
          fallbackStores={nearestFallback}
          selectedStoreId={selectedStoreId}
          onSelectStore={setSelectedStoreId}
          onSelectFallbackStore={handleSelectFallbackStore}
          onRelocate={handleMapRelocate}
        />
      )}

      {/* Food Rescue Mode Tabs & Results Header */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Rescue Mode Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {RESCUE_MODES.map((mode) => {
              const Icon = mode.icon;
              const active = rescueMode === mode.id;
              const modeCount = rescueModeCounts[mode.id] ?? 0;
              const activeStyle =
                mode.id === 'free'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : mode.id === 'urgent'
                    ? 'bg-urgent-600 text-white shadow-sm'
                    : 'bg-eco-700 text-white shadow-sm';
              const inactiveBadgeStyle =
                mode.id === 'free'
                  ? 'bg-teal-100 text-teal-800'
                  : mode.id === 'urgent'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-eco-100 text-eco-800';

              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setRescueMode(mode.id);
                    setSelectedStoreId(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-extrabold transition ${
                    active
                      ? activeStyle
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{mode.label}</span>
                  {!loading && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                        active ? 'bg-white/25 text-white' : inactiveBadgeStyle
                      }`}
                    >
                      {modeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <span className="rounded-full border border-eco-200 bg-eco-50 px-3 py-1 text-xs font-bold text-eco-800">
            Tìm thấy {displayedProducts.length} món khả dụng
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <p>
            Vị trí: <strong className="text-slate-700">{location.label}</strong> · Bán kính{' '}
            <strong className="text-slate-700">{radius}km</strong> · Giá và hạn sử dụng cập nhật
            theo thời gian thực
          </p>

          {selectedStoreId && (
            <button
              type="button"
              onClick={() => setSelectedStoreId(null)}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              <Store className="h-3.5 w-3.5 text-amber-700" />
              <span>Đang lọc: {selectedStoreName}</span>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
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
      ) : displayedProducts.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white py-12 px-6 text-center shadow-sm space-y-5">
          <div>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-eco-50 text-eco-700">
              <Utensils className="h-8 w-8" />
            </div>
            <h3 className="mt-4 text-base font-extrabold text-slate-900">
              Chưa tìm thấy món cần giải cứu trong bán kính {radius}km quanh {location.label}
            </h3>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-500">
              {location.id === 'gps'
                ? 'Có thể vị trí GPS hiện tại của bạn đang ở ngoài khu vực trung tâm TP. Quy Nhơn hoặc các cửa hàng gần đó chưa có món phù hợp bộ lọc.'
                : 'Hiện chưa có món phù hợp bộ lọc ở khu vực này, hoặc cửa hàng đã chốt đơn hôm nay. Hãy thử mở rộng bán kính hoặc quay về trung tâm TP. Quy Nhơn.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {radius < 10 && (
              <button
                type="button"
                onClick={() => setRadius(10)}
                className="rounded-xl bg-eco-700 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-eco-800"
              >
                Mở rộng bán kính 10km
              </button>
            )}
            <button
              type="button"
              onClick={resetToQuyNhonCenter}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-700"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Về trung tâm TP. Quy Nhơn</span>
            </button>
            {(selectedCategory || rescueMode !== 'all' || searchInput || selectedStoreId) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('');
                  setRescueMode('all');
                  setSearchInput('');
                  setSelectedStoreId(null);
                }}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>

          {/* Nearest Quy Nhon Fallback Stores */}
          {nearestFallback.length > 0 && (
            <div className="mx-auto max-w-3xl border-t border-slate-100 pt-5 text-left">
              <p className="mb-3 text-center text-xs font-extrabold text-slate-700">
                Các cửa hàng đối tác gần nhất tại TP. Quy Nhơn đang có món giải cứu:
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {nearestFallback.slice(0, 4).map((store) => (
                  <div
                    key={store.store_id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold text-slate-900">
                        {store.store_name}
                      </div>
                      {store.address && (
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {store.address}
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold text-eco-700">
                        {store.distance_km !== null && (
                          <span>Cách {formatDistance(store.distance_km)}</span>
                        )}
                        {store.active_items > 0 && <span>· {store.active_items} món đang mở</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectFallbackStore(store)}
                      className="shrink-0 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-eco-800"
                    >
                      Xem quán
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {displayedProducts.map((item) => {
            const slotsCount = item.pickup_slots?.length || 0;
            const livePricing = item.livePricing || computeLiveRescuePricing(item, nowMs);
            const effectivePrice = livePricing.effective_price;
            const isFreeRescue = livePricing.is_free_rescue;
            const extraMarkdown = livePricing.extra_markdown_percent;
            const isUrgentMarkdown =
              !isFreeRescue &&
              (extraMarkdown > 0 ||
                livePricing.rescue_tier === 'URGENT_MARKDOWN' ||
                livePricing.rescue_tier === 'LAST_CHANCE');
            const isExpired = livePricing.remaining_seconds <= 0;
            const isInactive = Boolean(item.status && item.status !== 'ACTIVE');
            const isReserveDisabled = item.available_stock <= 0 || isExpired || isInactive;
            const co2Saved = (Number(item.unit_weight_kg || 0) * 2.5).toFixed(2);
            const showBaseCrossedOut =
              !isFreeRescue &&
              Number(item.discount_price) > effectivePrice &&
              Number(item.discount_price) > 0;

            return (
              <article
                key={item.id}
                className={`group flex flex-col overflow-hidden rounded-3xl border bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg ${
                  isFreeRescue
                    ? 'border-teal-300 ring-1 ring-teal-200/70'
                    : isUrgentMarkdown
                      ? 'border-amber-300 ring-1 ring-amber-200/70'
                      : 'border-slate-200'
                }`}
              >
                {/* Image & Overlays */}
                <div className="relative h-44 overflow-hidden bg-slate-100">
                  <img
                    src={getProductImage(item)}
                    alt={item.name}
                    onError={handleFoodImageError}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    loading="lazy"
                  />

                  {/* Top-left Discount / Free Badge */}
                  {isFreeRescue ? (
                    <div className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-2.5 py-1 text-xs font-black text-white shadow-md">
                      <Gift className="h-3.5 w-3.5" />
                      <span>MIỄN PHÍ 0đ</span>
                    </div>
                  ) : (
                    <div className="absolute left-3 top-3 rounded-xl bg-crimson-600 px-2.5 py-1 text-xs font-black text-white shadow-md">
                      -{livePricing.discount_percent}%
                    </div>
                  )}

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

                  {/* Store Rescue Rate Badge or Weight */}
                  {item.store_zero_waste_rate !== null && item.store_zero_waste_rate > 0 ? (
                    <div
                      title="Tỷ lệ thực phẩm được cửa hàng giải cứu thành công"
                      className="absolute bottom-2.5 right-3 inline-flex items-center gap-1 rounded-lg bg-eco-900/85 px-2 py-1 text-[10px] font-bold text-emerald-100 backdrop-blur-sm"
                    >
                      <Award className="h-3 w-3 text-amber-300" />
                      <span>Giải cứu {Math.round(item.store_zero_waste_rate)}%</span>
                    </div>
                  ) : (
                    <div className="absolute bottom-2.5 right-3 rounded-lg bg-eco-800/90 px-2 py-1 text-[10px] font-bold text-emerald-100">
                      {formatWeightKg(item.unit_weight_kg)}
                    </div>
                  )}
                </div>

                {/* Urgent Auto-Markdown or Community Sharing Ribbon */}
                {isFreeRescue && (
                  <div className="flex items-center justify-between bg-gradient-to-r from-emerald-50 to-teal-50 px-4 py-1.5 text-[11px] font-bold text-teal-800 border-b border-teal-100">
                    <span className="inline-flex items-center gap-1">
                      <HeartHandshake className="h-3.5 w-3.5 text-teal-600" />
                      Chia sẻ 0đ cộng đồng cuối ca
                    </span>
                    <span className="text-[10px] font-semibold text-teal-700">Tối đa 2 suất</span>
                  </div>
                )}

                {isUrgentMarkdown && (
                  <div className="flex items-center justify-between bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-1.5 text-[11px] font-bold text-urgent-700 border-b border-amber-200/70">
                    <span className="inline-flex items-center gap-1">
                      <TrendingDown className="h-3.5 w-3.5 text-urgent-600" />
                      {extraMarkdown > 0
                        ? `Tự động giảm thêm ${extraMarkdown}% cận giờ`
                        : 'Ưu đãi giảm sâu cận giờ'}
                    </span>
                    <Sparkles className="h-3 w-3 text-urgent-500" />
                  </div>
                )}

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

                    {/* Real-time Countdown */}
                    <div>
                      <CountdownBadge expiryTime={item.expiry_time} nowMs={nowMs} />
                    </div>

                    {/* Next Auto-Markdown Hint */}
                    {!isFreeRescue &&
                      !isExpired &&
                      livePricing.next_markdown_in_seconds !== null &&
                      livePricing.next_markdown_in_seconds > 0 && (
                        <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-urgent-700">
                          <Sparkles className="h-3 w-3 shrink-0" />
                          <span>
                            Tự giảm thêm sau{' '}
                            {formatShortDuration(livePricing.next_markdown_in_seconds)}
                            {livePricing.next_markdown_price !== null
                              ? livePricing.next_markdown_price === 0
                                ? ' (về 0đ)'
                                : ` (còn ${formatCurrency(livePricing.next_markdown_price)})`
                              : ''}
                          </span>
                        </p>
                      )}

                    {/* Eco Impact per Item */}
                    <div className="flex items-center gap-1.5 rounded-xl bg-eco-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-eco-800">
                      <Leaf className="h-3.5 w-3.5 shrink-0 text-eco-600" />
                      <span>
                        Cứu {formatWeightKg(item.unit_weight_kg)} · Giảm {co2Saved} kg CO₂e
                      </span>
                    </div>

                    {/* Slots availability hint */}
                    <p className="text-[11px] text-slate-500">
                      {slotsCount > 0
                        ? `${slotsCount} khung giờ nhận món khả dụng hôm nay`
                        : 'Nhấn để xem khung giờ nhận hàng'}
                    </p>
                  </div>

                  {/* Price & Reserve Action */}
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-1.5">
                        {isFreeRescue ? (
                          <span className="text-lg font-black text-teal-700">0đ · Miễn phí</span>
                        ) : (
                          <span
                            className={`text-lg font-black ${
                              isUrgentMarkdown ? 'text-urgent-600' : 'text-eco-700'
                            }`}
                          >
                            {formatCurrency(effectivePrice)}
                          </span>
                        )}
                        {showBaseCrossedOut && (
                          <span className="text-xs font-semibold text-slate-500 line-through">
                            {formatCurrency(item.discount_price)}
                          </span>
                        )}
                        <span className="text-xs text-slate-400 line-through">
                          {formatCurrency(item.original_price)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        {isFreeRescue ? '0đ' : 'Tại quầy'}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isReserveDisabled}
                      onClick={() => handleClickReserve(item)}
                      className={`mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold text-white shadow-sm transition disabled:cursor-not-allowed disabled:bg-slate-300 ${
                        isFreeRescue
                          ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700'
                          : isUrgentMarkdown
                            ? 'bg-urgent-600 hover:bg-urgent-700'
                            : 'bg-eco-700 hover:bg-eco-800'
                      }`}
                    >
                      {isFreeRescue ? (
                        <Gift className="h-4 w-4" />
                      ) : (
                        <ShoppingBag className="h-4 w-4" />
                      )}
                      <span>
                        {isExpired
                          ? 'Đã hết hạn'
                          : isInactive
                            ? 'Tạm ngưng bán'
                            : item.available_stock <= 0
                              ? 'Đã hết suất'
                              : isFreeRescue
                                ? 'Nhận suất 0đ'
                                : 'Đặt giữ giải cứu'}
                      </span>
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
            refreshImpact();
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

      {/* Dynamic Cancellation Modal */}
      {cancellingOrder && (
        <CancelOrderModal
          order={cancellingOrder}
          onClose={() => setCancellingOrder(null)}
          onCancelled={() => {
            setCancellingOrder(null);
            fetchProducts();
            refreshImpact();
          }}
        />
      )}
    </div>
  );
}
