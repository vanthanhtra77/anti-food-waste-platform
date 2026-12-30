import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  Leaf,
  MapPin,
  QrCode,
  Recycle,
  RefreshCw,
  Settings,
  Star,
  Store,
} from 'lucide-react';
import { discoveryApi, merchantApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';
import CheckInScannerTab from '../components/merchant/CheckInScannerTab';
import InventoryTab from '../components/merchant/InventoryTab';
import SlotsTab from '../components/merchant/SlotsTab';
import StoreOrdersTab from '../components/merchant/StoreOrdersTab';
import StoreReviewsTab from '../components/merchant/StoreReviewsTab';
import StoreSettingsModal from '../components/merchant/StoreSettingsModal';
import RescueTrendCharts from '../components/analytics/RescueTrendCharts';
import { downloadCsv } from '../utils/exportCsv';
import {
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  ORDER_STATUS_META,
  STORE_APPROVAL_META,
} from '../utils/format';

const MERCHANT_TABS = [
  { id: 'scanner', label: 'Quét QR giao nhận', Icon: QrCode },
  { id: 'inventory', label: 'Kho hàng & Giải cứu 0đ', Icon: Boxes },
  { id: 'slots', label: 'Khung giờ nhận hàng', Icon: CalendarClock },
  { id: 'orders', label: 'Đơn hàng tại quầy', Icon: ClipboardList },
  { id: 'reviews', label: 'Đánh giá từ khách', Icon: Star },
];

export default function MerchantPosPage() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('scanner');
  const [loading, setLoading] = useState(true);
  const [showStoreSettings, setShowStoreSettings] = useState(false);

  const [dashboard, setDashboard] = useState(null);
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [slots, setSlots] = useState([]);
  const [categories, setCategories] = useState([]);
  const [reviewsData, setReviewsData] = useState({
    items: [],
    review_count: 0,
    avg_rating: null,
    rating_distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, ordRes, prodRes, slotRes, catRes, revRes] = await Promise.all([
        merchantApi.getDashboard(),
        merchantApi.getOrders(),
        merchantApi.getProducts(),
        merchantApi.getSlots(),
        discoveryApi.getCategories().catch(() => []),
        merchantApi.getReviews().catch(() => ({
          items: [],
          review_count: 0,
          avg_rating: null,
          rating_distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        })),
      ]);
      setDashboard(dashRes);
      setOrders(ordRes || []);
      setProducts(prodRes || []);
      setSlots(slotRes || []);
      setCategories(catRes || []);
      setReviewsData(revRes);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Refresh merchant dashboard & inventory when EcoBot triggers a 1-click 0đ conversion
  useEffect(() => {
    const handleMerchantChanged = () => loadAll();
    window.addEventListener('ecorescue:merchant-changed', handleMerchantChanged);
    return () => window.removeEventListener('ecorescue:merchant-changed', handleMerchantChanged);
  }, [loadAll]);

  const store = dashboard?.store;
  const kpis = dashboard?.kpis || dashboard || {};
  const stockSummary = dashboard?.stock_summary || kpis || {};

  const completedOrders = Number(kpis.completed_orders ?? 0);
  const pendingOrdersCount = Number(
    kpis.pending_orders ?? orders.filter((o) => o.order_status === 'PENDING').length
  );
  const totalCodRevenue = Number(kpis.total_cod_revenue ?? 0);
  const totalSavedKg = Number(kpis.total_saved_kg ?? 0);

  const totalInit = Number(stockSummary.total_initial_stock ?? 0);
  const totalAvail = Number(stockSummary.total_available_stock ?? 0);
  const totalRes = Number(stockSummary.total_reserved_stock ?? 0);
  const totalSold = Number(stockSummary.total_sold_stock ?? 0);
  const totalExp = Number(stockSummary.total_expired_unsold_stock ?? 0);

  const zeroWasteRate =
    kpis.zero_waste_rate !== undefined && kpis.zero_waste_rate !== null
      ? Number(kpis.zero_waste_rate)
      : totalSold + totalExp > 0
        ? Math.round((totalSold / (totalSold + totalExp)) * 1000) / 10
        : 0;
  const zeroWasteRateLabel = `${zeroWasteRate.toFixed(1).replace(/\.0$/, '')}%`;

  const storeMapsUrl =
    store?.latitude && store?.longitude
      ? `https://www.google.com/maps/search/?api=1&query=${store.latitude},${store.longitude}`
      : store?.address
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.address)}`
        : null;

  const storeMeta = STORE_APPROVAL_META[store?.approval_status] || STORE_APPROVAL_META.APPROVED;

  const handleExportMerchantCsv = () => {
    const headers = [
      'Mã đơn',
      'Khách hàng',
      'SĐT',
      'Sản phẩm',
      'Số lượng',
      'Tổng tiền (VNĐ)',
      'Khối lượng cứu (kg)',
      'Trạng thái',
      'Thời gian đặt',
    ];
    const rows = orders.map((o) => [
      o.order_code,
      o.customer_name || '',
      o.customer_phone || '',
      o.product_name,
      o.quantity,
      o.total_amount,
      o.order_saved_kg,
      ORDER_STATUS_META[o.order_status]?.label || o.order_status,
      formatDateTimeVN(o.created_at),
    ]);
    downloadCsv(`ecorescue-cua-hang-${store?.id || 'pos'}-don-hang.csv`, headers, rows);
    toast.success(`Đã xuất báo cáo CSV gồm ${rows.length} đơn hàng tại quầy.`);
  };

  if (!dashboard && loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-900/90 p-6" />
        <div className="flex gap-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 w-36 animate-pulse rounded-xl bg-slate-200" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="h-80 animate-pulse rounded-3xl border border-slate-200 bg-white" />
          <div className="h-80 animate-pulse rounded-3xl border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Store POS Header */}
      <section className="rounded-3xl bg-slate-900 p-6 text-white shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/20 text-amber-300">
              <Store className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black tracking-tight">
                  {store?.store_name || 'Cổng Thu ngân Đối tác Cửa hàng'}
                </h1>
                {store?.approval_status && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${storeMeta.badgeClass}`}
                  >
                    {storeMeta.label}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>
                    {store?.address || 'Hệ thống quản lý quầy giải cứu thực phẩm cận hạn Quy Nhơn'}
                  </span>
                </span>
                {storeMapsUrl && (
                  <a
                    href={storeMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/25"
                  >
                    <span>Google Maps</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {store?.open_time && store?.close_time && (
                  <span className="text-slate-400">
                    · Mở cửa: {formatTimeHM(store.open_time)}–{formatTimeHM(store.close_time)}{' '}
                    (ngừng nhận đơn trước đóng cửa {store.cut_off_minutes} phút)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {store && (
              <button
                type="button"
                onClick={() => setShowStoreSettings(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Cài đặt cửa hàng</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới dữ liệu quầy</span>
            </button>
          </div>
        </div>

        {/* Store Approval Notice Banner when not yet APPROVED */}
        {store?.approval_status && store.approval_status !== 'APPROVED' && (
          <div className="mt-4 flex items-start gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/15 p-4 text-xs text-amber-100">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div className="space-y-1">
              <p className="font-extrabold text-amber-200">
                Cửa hàng hiện ở trạng thái: {storeMeta.label}
              </p>
              <p className="leading-relaxed text-amber-100/90">
                Trong khi chờ Quản trị viên phê duyệt hồ sơ ATVSTP, các thao tác đăng bán món mới,
                tạo khung giờ và bàn giao đơn sẽ tạm khóa. Bạn vẫn có thể cập nhật thông tin địa
                chỉ, giờ hoạt động và hồ sơ chứng nhận trong mục &ldquo;Cài đặt cửa hàng&rdquo;.
              </p>
            </div>
          </div>
        )}

        {/* Top Live KPI Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Đơn đã bàn giao</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-white">
              {completedOrders} <span className="text-xs font-semibold text-slate-400">đơn</span>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Đơn đang chờ nhận</span>
              <Clock className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-amber-300">
              {pendingOrdersCount}{' '}
              <span className="text-xs font-semibold text-slate-400">đơn chờ</span>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Doanh thu tiền mặt thu hồi</span>
              <Banknote className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-white">
              {formatCurrency(totalCodRevenue)}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Thực phẩm giải cứu</span>
              <Leaf className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-emerald-300">
              {formatWeightKg(totalSavedKg)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              ≈ {(totalSavedKg * 2.5).toFixed(2)} kg CO₂e giảm phát thải
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-200">
              <span>Tỷ lệ giải cứu thành công</span>
              <Recycle className="h-4 w-4 text-emerald-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-emerald-300">
              {zeroWasteRateLabel}
            </div>
            <div className="mt-0.5 text-[11px] text-emerald-200/80">
              {totalSold} đã cứu · {totalExp} hết hạn
            </div>
          </div>
        </div>

        {/* 4-State Stock Breakdown Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-xs">
          <span className="font-bold text-slate-300">Tổng quan phân bổ tồn kho:</span>
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-bold text-emerald-300">
              Đang mở bán <span className="text-[10px] font-normal text-slate-400">(khả dụng)</span>
              : {totalAvail}
            </span>
            <span className="font-bold text-amber-300">Khách đang giữ: {totalRes}</span>
            <span className="font-bold text-sky-300">Đã bàn giao: {totalSold}</span>
            <span className="font-bold text-rose-300">Hết hạn / Thu hồi: {totalExp}</span>
            <span className="font-black text-white">Tổng mở bán: {totalInit}</span>
          </div>
        </div>
      </section>

      {/* 7-Day Trend Chart & Stock Ratio */}
      <RescueTrendCharts
        title="Biểu đồ giải cứu 7 ngày gần nhất tại Cửa hàng"
        subtitle="Theo dõi khối lượng thực phẩm giải cứu, doanh thu thu hồi và số đơn hoàn tất theo ngày"
        dailyTrends={dashboard?.daily_trends || []}
        stockBreakdown={stockSummary}
        onExportCsv={handleExportMerchantCsv}
        exportLabel="Xuất CSV đơn hàng"
      />

      {/* POS Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {MERCHANT_TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                active
                  ? 'bg-eco-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {id === 'scanner' && pendingOrdersCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                    active ? 'bg-amber-400 text-slate-900' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {pendingOrdersCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'scanner' && (
        <CheckInScannerTab pendingOrders={orders} onHandoverComplete={loadAll} />
      )}

      {activeTab === 'inventory' && (
        <InventoryTab products={products} categories={categories} onChanged={loadAll} />
      )}

      {activeTab === 'slots' && <SlotsTab slots={slots} onChanged={loadAll} />}

      {activeTab === 'orders' && <StoreOrdersTab orders={orders} onChanged={loadAll} />}

      {activeTab === 'reviews' && <StoreReviewsTab reviewsData={reviewsData} />}

      {showStoreSettings && store && (
        <StoreSettingsModal
          store={store}
          onClose={() => setShowStoreSettings(false)}
          onSaved={loadAll}
        />
      )}
    </div>
  );
}
