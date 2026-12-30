import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Cloud,
  Gift,
  Leaf,
  Lock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Star,
  Store,
  Trees,
  Utensils,
  XCircle,
} from 'lucide-react';
import { ordersApi } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useServerClock } from '../hooks/useServerClock';
import QrTicketModal from '../components/customer/QrTicketModal';
import CancelOrderModal from '../components/customer/CancelOrderModal';
import ReviewModal from '../components/customer/ReviewModal';
import {
  formatCountdown,
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  getRemainingSeconds,
  ORDER_STATUS_META,
} from '../utils/format';

const TABS = [
  { id: 'ALL', label: 'Tất cả đơn' },
  { id: 'PENDING', label: 'Đang chờ nhận' },
  { id: 'COMPLETED', label: 'Đã giải cứu xong' },
  { id: 'OTHER', label: 'Đã hủy / Quá hạn' },
];

export default function MyOrdersPage() {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const { nowMs } = useServerClock();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('ALL');

  const [activeTicket, setActiveTicket] = useState(null);
  const [loadingTicketId, setLoadingTicketId] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(null);
  const [reviewingOrder, setReviewingOrder] = useState(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const [res] = await Promise.all([ordersApi.getMyOrders(), refreshProfile()]);
      setOrders(res.items || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [refreshProfile, toast]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    const handleOrderChanged = () => loadOrders();
    window.addEventListener('ecorescue:order-changed', handleOrderChanged);
    return () => window.removeEventListener('ecorescue:order-changed', handleOrderChanged);
  }, [loadOrders]);

  const filteredOrders = useMemo(() => {
    if (tab === 'ALL') return orders;
    if (tab === 'PENDING') return orders.filter((o) => o.order_status === 'PENDING');
    if (tab === 'COMPLETED') return orders.filter((o) => o.order_status === 'COMPLETED');
    return orders.filter((o) => o.order_status !== 'PENDING' && o.order_status !== 'COMPLETED');
  }, [orders, tab]);

  const completedSavedKg = useMemo(() => {
    const fromOrders = orders
      .filter((o) => o.order_status === 'COMPLETED')
      .reduce((acc, o) => acc + Number(o.order_saved_kg || 0), 0);
    return Math.max(fromOrders, Number(user?.total_saved_kg || 0));
  }, [orders, user]);

  const co2SavedKg = completedSavedKg * 2.5;
  const mealsSaved = completedSavedKg / 0.4;
  const treesEquivalent = co2SavedKg / 21.77;

  const handleOpenTicket = async (order) => {
    setLoadingTicketId(order.id);
    try {
      const ticket = await ordersApi.getOrderTicket(order.id);
      setActiveTicket(ticket);
    } catch (err) {
      if (order.qr_token) {
        setActiveTicket({ order, qr_token: order.qr_token });
      } else {
        toast.error(err);
      }
    } finally {
      setLoadingTicketId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Eco Impact Dashboard */}
      <section className="rounded-3xl bg-gradient-to-br from-eco-800 via-eco-700 to-teal-700 p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-emerald-100">
              <Leaf className="h-3.5 w-3.5" />
              <span>Hành trình sống xanh của {user?.full_name}</span>
            </div>
            <h1 className="mt-2 text-2xl font-black tracking-tight">
              Đơn hàng giải cứu & Tác động môi trường
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
                user?.is_locked
                  ? 'border-crimson-300 bg-crimson-600 text-white'
                  : (user?.active_violations_30d || 0) >= 2
                    ? 'border-amber-300 bg-amber-500/20 text-amber-100'
                    : 'border-white/20 bg-white/10 text-emerald-100'
              }`}
            >
              {user?.is_locked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              <span>
                Lịch sử đúng hẹn 30 ngày: {user?.active_violations_30d ?? 0}/3 lần lưu ý
                {user?.is_locked && ` · Mở lại vào ${formatDateTimeVN(user.penalty_until)}`}
              </span>
            </div>

            <button
              type="button"
              onClick={loadOrders}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100">
              <Leaf className="h-4 w-4 text-emerald-300" />
              <span>Thực phẩm đã giải cứu</span>
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {formatWeightKg(completedSavedKg)}
            </div>
            <p className="mt-0.5 text-[11px] text-emerald-100/80">
              Tổng từ các đơn đã nhận thành công
            </p>
          </div>

          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100">
              <Cloud className="h-4 w-4 text-sky-200" />
              <span>CO₂ ngăn phát thải</span>
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {co2SavedKg.toFixed(2)} kg CO₂e
            </div>
            <p className="mt-0.5 text-[11px] text-emerald-100/80">
              Quy đổi chuẩn: 1kg = 2.5kg CO₂e
            </p>
          </div>

          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100">
              <Utensils className="h-4 w-4 text-amber-300" />
              <span>Bữa ăn quy đổi</span>
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">{mealsSaved.toFixed(1)} bữa</div>
            <p className="mt-0.5 text-[11px] text-emerald-100/80">Trung bình 0.40 kg mỗi bữa ăn</p>
          </div>

          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100">
              <Trees className="h-4 w-4 text-lime-300" />
              <span>Cây xanh tương đương</span>
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {treesEquivalent.toFixed(2)} cây/năm
            </div>
            <p className="mt-0.5 text-[11px] text-emerald-100/80">Hấp thụ ~21.77 kg CO₂/năm</p>
          </div>
        </div>
      </section>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-eco-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-eco-200 bg-eco-50 px-4 py-2 text-xs font-extrabold text-eco-800 hover:bg-eco-100"
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          <span>Khám phá thêm món</span>
        </Link>
      </div>

      {/* Orders List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-3xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white py-14 text-center shadow-sm">
          <QrCode className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-sm font-extrabold text-slate-800">
            Chưa có đơn hàng nào trong mục này
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Hãy khám phá các món ăn cận hạn quanh TP. Quy Nhơn và bắt đầu giải cứu ngay hôm nay!
          </p>
          <Link
            to="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-4 py-2 text-xs font-bold text-white hover:bg-eco-800"
          >
            Đi tới trang Khám phá
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const meta = ORDER_STATUS_META[order.order_status] || ORDER_STATUS_META.PENDING;
            const isPending = order.order_status === 'PENDING';
            const isCompleted = order.order_status === 'COMPLETED';
            const isCancelledOrExpired = !isPending && !isCompleted;
            const isFreeRescue = Boolean(
              order.is_free_rescue || Number(order.total_amount ?? 0) === 0
            );
            const remaining = isPending ? getRemainingSeconds(order.expires_at, nowMs) : 0;
            const isExpiredLocal = isPending && remaining <= 0;

            return (
              <div
                key={order.id}
                className={`rounded-3xl border bg-white p-5 shadow-sm transition hover:shadow-md ${
                  isFreeRescue ? 'border-teal-200' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  {/* Left Order Info */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-black text-slate-900">
                        {order.order_code}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      {isFreeRescue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                          <Gift className="h-3 w-3" />
                          Suất 0đ cộng đồng
                        </span>
                      )}
                      {isPending &&
                        (remaining > 0 ? (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-900 tabular-nums">
                            Còn {formatCountdown(remaining)}
                          </span>
                        ) : (
                          <span className="rounded-full border border-crimson-200 bg-crimson-100 px-2.5 py-0.5 text-[11px] font-bold text-crimson-700">
                            Đã quá hạn nhận
                          </span>
                        ))}
                    </div>

                    <h3 className="text-base font-extrabold text-slate-900">
                      {order.quantity} × {order.product_name}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                        <Store className="h-3.5 w-3.5 text-eco-600" />
                        {order.store_name}
                      </span>
                      {order.slot_start && order.slot_end && (
                        <span>
                          Khung nhận:{' '}
                          <strong>
                            {formatTimeHM(order.slot_start)} — {formatTimeHM(order.slot_end)}
                          </strong>
                        </span>
                      )}
                      {isCompleted ? (
                        <span>
                          Cứu được:{' '}
                          <strong className="text-eco-700">
                            {formatWeightKg(order.order_saved_kg)}
                          </strong>
                        </span>
                      ) : isPending ? (
                        <span>
                          Dự kiến cứu:{' '}
                          <strong className="text-amber-700">
                            {formatWeightKg(order.order_saved_kg)}
                          </strong>
                        </span>
                      ) : (
                        <span className="text-slate-400">
                          Khối lượng:{' '}
                          <strong className="font-semibold text-slate-500">
                            {formatWeightKg(order.order_saved_kg)}
                          </strong>
                        </span>
                      )}
                      <span>Đặt lúc: {formatDateTimeVN(order.created_at)}</span>
                    </div>

                    {order.cancel_reason && (
                      <p className="text-xs italic text-slate-500">
                        Lý do / Ghi chú: {order.cancel_reason}
                      </p>
                    )}
                    {isExpiredLocal && (
                      <p className="text-[11px] font-medium text-crimson-600">
                        Đơn đã quá hạn nhận hàng — vui lòng nhấn &ldquo;Làm mới&rdquo; để cập nhật
                        trạng thái mới nhất.
                      </p>
                    )}
                  </div>

                  {/* Right Price & Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 md:flex-col md:items-end md:border-t-0 md:pt-0">
                    <div className="text-left md:text-right">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {isCancelledOrExpired
                          ? order.order_status === 'EXPIRED'
                            ? 'Giá trị đơn (quá hạn)'
                            : 'Giá trị đơn (đã hủy)'
                          : isFreeRescue
                            ? 'Chi phí tại quầy'
                            : isCompleted
                              ? 'Đã thanh toán tại quầy'
                              : 'Thanh toán tại quầy'}
                      </div>
                      <div
                        className={`text-lg font-black ${
                          isCancelledOrExpired
                            ? 'text-slate-400 line-through'
                            : isFreeRescue
                              ? 'text-teal-700'
                              : 'text-eco-700'
                        }`}
                      >
                        {isFreeRescue ? 'Miễn phí 0đ' : formatCurrency(order.total_amount)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={loadingTicketId === order.id}
                            onClick={() => handleOpenTicket(order)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50 ${
                              isFreeRescue
                                ? 'bg-teal-600 hover:bg-teal-700'
                                : 'bg-eco-700 hover:bg-eco-800'
                            }`}
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>{loadingTicketId === order.id ? 'Đang tải...' : 'Mở vé QR'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExpiredLocal}
                            title={
                              isExpiredLocal
                                ? 'Đơn đã quá hạn nhận — nhấn Làm mới để cập nhật trạng thái'
                                : 'Hủy đơn hàng này'
                            }
                            onClick={() => setCancellingOrder(order)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-crimson-200 bg-crimson-50 px-3.5 py-2 text-xs font-bold text-crimson-700 hover:bg-crimson-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Hủy đơn</span>
                          </button>
                        </>
                      )}

                      {isCompleted && !order.has_review && (
                        <button
                          type="button"
                          onClick={() => setReviewingOrder(order)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-900 shadow-sm hover:bg-amber-400"
                        >
                          <Star className="h-3.5 w-3.5" />
                          <span>Đánh giá cửa hàng</span>
                        </button>
                      )}

                      {isCompleted && order.has_review && (
                        <span className="inline-flex items-center gap-1 rounded-xl border border-eco-200 bg-eco-50 px-3 py-1.5 text-xs font-bold text-eco-700">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          <span>Đã đánh giá</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modals */}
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

      {cancellingOrder && (
        <CancelOrderModal
          order={cancellingOrder}
          onClose={() => setCancellingOrder(null)}
          onCancelled={() => {
            setCancellingOrder(null);
            loadOrders();
          }}
        />
      )}

      {reviewingOrder && (
        <ReviewModal
          order={reviewingOrder}
          onClose={() => setReviewingOrder(null)}
          onSubmitted={() => {
            setReviewingOrder(null);
            loadOrders();
          }}
        />
      )}
    </div>
  );
}
