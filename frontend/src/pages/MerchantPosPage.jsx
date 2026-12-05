import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Leaf,
  QrCode,
  RefreshCw,
  Store,
} from 'lucide-react';
import { discoveryApi, merchantApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';
import CheckInScannerTab from '../components/merchant/CheckInScannerTab';
import InventoryTab from '../components/merchant/InventoryTab';
import SlotsTab from '../components/merchant/SlotsTab';
import StoreOrdersTab from '../components/merchant/StoreOrdersTab';
import { formatCurrency, formatTimeHM, formatWeightKg, STORE_APPROVAL_META } from '../utils/format';

const MERCHANT_TABS = [
  { id: 'scanner', label: 'Quét QR Check-in (2 bước)', Icon: QrCode },
  { id: 'inventory', label: 'Kho 4 Trạng thái & Recall', Icon: Boxes },
  { id: 'slots', label: 'Khung giờ Pickup Slots', Icon: CalendarClock },
  { id: 'orders', label: 'Đơn hàng Cửa hàng', Icon: ClipboardList },
];

export default function MerchantPosPage() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('scanner');
  const [loading, setLoading] = useState(true);

  const [dashboard, setDashboard] = useState(null);
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [slots, setSlots] = useState([]);
  const [categories, setCategories] = useState([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, ordRes, prodRes, slotRes, catRes] = await Promise.all([
        merchantApi.getDashboard(),
        merchantApi.getOrders(),
        merchantApi.getProducts(),
        merchantApi.getSlots(),
        discoveryApi.getCategories().catch(() => []),
      ]);
      setDashboard(dashRes);
      setOrders(ordRes || []);
      setProducts(prodRes || []);
      setSlots(slotRes || []);
      setCategories(catRes || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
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

  const storeMeta = STORE_APPROVAL_META[store?.approval_status] || STORE_APPROVAL_META.APPROVED;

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
                  {store?.store_name || 'Cổng Thu ngân Merchant POS'}
                </h1>
                {store?.approval_status && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${storeMeta.badgeClass}`}
                  >
                    {storeMeta.label}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-300">
                {store?.address || 'Hệ thống quản lý quầy thanh lý thực phẩm cận hạn'}
                {store?.open_time && store?.close_time && (
                  <span className="ml-2 text-emerald-300">
                    · Giờ mở cửa: {formatTimeHM(store.open_time)}–{formatTimeHM(store.close_time)}{' '}
                    (Cut-off {store.cut_off_minutes} phút)
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Đồng bộ POS</span>
          </button>
        </div>

        {/* Top Live KPI Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
              <span className="text-xs font-semibold text-slate-400">PENDING</span>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Doanh thu COD thu hồi</span>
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
        </div>

        {/* 4-State Stock Breakdown Strip (BR-03) */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-xs">
          <span className="font-bold text-slate-300">Tổng quan Tồn kho 4 Trạng thái (BR-03):</span>
          <div className="flex flex-wrap items-center gap-4 font-mono">
            <span className="text-emerald-300 font-bold">Available: {totalAvail}</span>
            <span className="text-amber-300 font-bold">Reserved: {totalRes}</span>
            <span className="text-sky-300 font-bold">Sold: {totalSold}</span>
            <span className="text-rose-300 font-bold">Expired/Recalled: {totalExp}</span>
            <span className="text-white font-black">Total Initial: {totalInit}</span>
          </div>
        </div>
      </section>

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
    </div>
  );
}
