import { useEffect, useMemo, useState } from 'react';
import { Gift, Phone, User, X, XCircle } from 'lucide-react';
import { ordersApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  ORDER_STATUS_META,
} from '../../utils/format';

const STATUS_FILTERS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'PENDING', label: 'Chờ lấy tại quầy' },
  { id: 'COMPLETED', label: 'Đã hoàn tất' },
  { id: 'CANCELLED', label: 'Đã hủy / Hết hạn' },
];

const DEFAULT_MERCHANT_CANCEL_REASON =
  'Sự cố chất lượng hoặc vận hành tại quầy — cửa hàng chủ động hủy';

export default function StoreOrdersTab({ orders = [], onChanged }) {
  const toast = useToast();
  const [filter, setFilter] = useState('ALL');
  const [cancellingOrder, setCancellingOrder] = useState(null);
  const [cancelReason, setCancelReason] = useState(DEFAULT_MERCHANT_CANCEL_REASON);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!cancellingOrder) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setCancellingOrder(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancellingOrder]);

  const handleOpenCancelModal = (order) => {
    setCancelReason(DEFAULT_MERCHANT_CANCEL_REASON);
    setCancellingOrder(order);
  };

  const filtered = useMemo(() => {
    if (filter === 'ALL') return orders;
    if (filter === 'PENDING') return orders.filter((o) => o.order_status === 'PENDING');
    if (filter === 'COMPLETED') return orders.filter((o) => o.order_status === 'COMPLETED');
    return orders.filter((o) => o.order_status !== 'PENDING' && o.order_status !== 'COMPLETED');
  }, [orders, filter]);

  const handleMerchantCancel = async (e) => {
    e.preventDefault();
    if (!cancellingOrder) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      toast.warning('Vui lòng nhập lý do hủy đơn (tối thiểu 3 ký tự).');
      return;
    }
    setSubmitting(true);
    try {
      await ordersApi.cancelOrder(cancellingOrder.id, trimmed);
      toast.warning(
        `Đã hủy đơn ${cancellingOrder.order_code} do sự cố cửa hàng (không tính điểm phạt cho khách hàng).`
      );
      setCancellingOrder(null);
      onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            Danh sách Đơn hàng tại Cửa hàng
          </h3>
          <p className="text-xs text-slate-500">
            Khi cửa hàng chủ động hủy đơn do sự cố, khách hàng sẽ không bị tính điểm phạt và phần
            hàng đặt giữ sẽ được loại khỏi tồn kho mở bán.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                filter === f.id
                  ? 'bg-eco-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              <th className="px-3 py-3">Mã đơn</th>
              <th className="px-3 py-3">Khách hàng</th>
              <th className="px-3 py-3">Món ăn & Khung giờ</th>
              <th className="px-3 py-3 text-right">Thanh toán / Khối lượng</th>
              <th className="px-3 py-3">Trạng thái</th>
              <th className="px-3 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((o) => {
              const meta = ORDER_STATUS_META[o.order_status] || ORDER_STATUS_META.PENDING;
              const isFreeOrder = Boolean(o.is_free_rescue) || Number(o.total_amount) === 0;
              const statusLabel =
                o.order_status === 'COMPLETED' && isFreeOrder ? 'Đã bàn giao (0đ)' : meta.label;

              return (
                <tr key={o.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3.5 align-top">
                    <div className="font-mono font-black text-slate-900">{o.order_code}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {formatDateTimeVN(o.created_at)}
                    </div>
                  </td>
                  <td className="px-3 py-3.5 align-top">
                    <div className="flex items-center gap-1 font-bold text-slate-800">
                      <User className="h-3.5 w-3.5 text-slate-400" />
                      <span>{o.customer_name || 'Khách hàng'}</span>
                    </div>
                    {o.customer_phone && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                        <Phone className="h-3 w-3 text-slate-400" />
                        <span>{o.customer_phone}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3.5 align-top">
                    <div className="font-bold text-slate-900">
                      {o.quantity} × {o.product_name}
                    </div>
                    {o.slot_start && o.slot_end && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Khung nhận: {formatTimeHM(o.slot_start)} — {formatTimeHM(o.slot_end)}
                      </div>
                    )}
                    {o.cancel_reason && (
                      <div className="mt-0.5 text-[11px] italic text-slate-400">
                        {o.cancel_reason}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3.5 align-top text-right">
                    {isFreeOrder ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                        <Gift className="h-3 w-3" />
                        Miễn phí 0đ
                      </span>
                    ) : (
                      <div className="font-black text-eco-700">
                        {formatCurrency(o.total_amount)}
                      </div>
                    )}
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {formatWeightKg(o.order_saved_kg)}
                    </div>
                  </td>
                  <td className="px-3 py-3.5 align-top">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                    >
                      {statusLabel}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 align-top text-right">
                    {o.order_status === 'PENDING' ? (
                      <button
                        type="button"
                        onClick={() => handleOpenCancelModal(o)}
                        className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-2.5 py-1.5 text-[11px] font-bold text-crimson-700 hover:bg-crimson-100"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Hủy sự cố</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  Không có đơn hàng nào phù hợp bộ lọc.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Merchant Cancel Modal */}
      {cancellingOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="merchant-cancel-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-urgent-600 px-6 py-4 text-white">
              <div>
                <h4 id="merchant-cancel-modal-title" className="text-base font-extrabold">
                  Cửa hàng hủy đơn sự cố
                </h4>
                <p className="text-xs text-orange-100">Đơn {cancellingOrder.order_code}</p>
              </div>
              <button
                type="button"
                onClick={() => setCancellingOrder(null)}
                aria-label="Đóng"
                className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleMerchantCancel} className="p-6 space-y-4">
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                Đơn hàng sẽ được hủy theo diện sự cố cửa hàng. Khách hàng{' '}
                <strong>không bị tính điểm phạt</strong> và số suất đặt giữ sẽ được chuyển khỏi tồn
                kho mở bán.
              </p>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Lý do hủy bắt buộc
                </label>
                <textarea
                  rows={3}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs focus:border-urgent-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancellingOrder(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-urgent-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-urgent-700 disabled:opacity-50"
                >
                  {submitting ? 'Đang hủy...' : 'Xác nhận Hủy đơn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
