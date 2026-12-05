import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { ordersApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useServerClock } from '../../hooks/useServerClock';
import { evaluateCancellationPenalty, formatDateTimeVN, formatTimeHM } from '../../utils/format';

const CANCEL_REASONS = [
  'Có việc bận đột xuất không thể qua nhận đúng giờ',
  'Trùng lịch học / lịch họp công ty',
  'Thời tiết xấu hoặc gặp sự cố di chuyển',
  'Đặt nhầm khung giờ nhận hàng',
];

export default function CancelOrderModal({ order, onClose, onCancelled }) {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const { nowMs } = useServerClock();

  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [acknowledgePenalty, setAcknowledgePenalty] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const evalResult = evaluateCancellationPenalty(order?.slot_end, nowMs);
  const isLate =
    typeof order?.will_incur_late_penalty === 'boolean' && !order?.slot_end
      ? order.will_incur_late_penalty
      : evalResult.isLate;

  const currentViolations = Number(user?.active_violations_30d ?? 0);

  const handleConfirmCancel = async () => {
    if (isLate && !acknowledgePenalty) {
      toast.warning('Vui lòng xác nhận bạn đã hiểu quy định phạt hủy muộn (BR-05).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await ordersApi.cancelOrder(order.id, reason);
      await refreshProfile();
      if (res?.penalty_applied) {
        toast.warning(
          res?.penalty_locked_until
            ? `Đơn ${order.order_code} đã hủy muộn (+1 lỗi). Tài khoản bị tạm khóa đến ${formatDateTimeVN(
                res.penalty_locked_until
              )} theo BR-06.`
            : `Đơn ${order.order_code} đã hủy muộn và ghi nhận +1 lỗi LATE_CANCEL (BR-05).`,
          'Hủy muộn có chế tài'
        );
      } else {
        toast.success(
          `Đã hủy đơn ${order.order_code} miễn phí (0 lỗi). Tồn kho đã được hoàn về kệ bán.`,
          'Hủy đơn thành công'
        );
      }
      onCancelled(res);
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* Header */}
        <div
          className={`flex items-center justify-between px-6 py-4 text-white ${
            isLate ? 'bg-crimson-600' : 'bg-eco-700'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isLate ? (
              <ShieldAlert className="h-5 w-5 text-rose-100" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-emerald-200" />
            )}
            <div>
              <h3 className="text-base font-extrabold">
                {isLate ? 'Cảnh báo Hủy muộn sát giờ (BR-05)' : 'Xác nhận Hủy đơn hàng'}
              </h3>
              <p className="text-xs opacity-90">
                Đơn {order?.order_code} · {order?.product_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {!isLate ? (
            <div className="rounded-2xl border border-eco-200 bg-eco-50 p-4 text-xs text-eco-900 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-eco-800 text-sm">
                <CheckCircle2 className="h-4 w-4 text-eco-600" />
                <span>Hủy miễn phí — 0 lỗi vi phạm</span>
              </div>
              <p className="leading-relaxed">
                Thời điểm hiện tại đang trước mốc kết thúc khung giờ ít nhất 30 phút
                {evalResult.freeDeadlineMs
                  ? ` (hạn hủy miễn phí: ${formatTimeHM(evalResult.freeDeadlineMs)})`
                  : ''}
                . Số lượng đặt giữ sẽ được hoàn về <code>available_stock</code> để người khác giải
                cứu.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-crimson-300 bg-crimson-50 p-4 text-xs text-crimson-900 space-y-2">
              <div className="flex items-center gap-2 font-extrabold text-crimson-700 text-sm">
                <AlertTriangle className="h-4 w-4 text-crimson-600" />
                <span>Hủy muộn — Bị ghi nhận +1 lỗi LATE_CANCEL!</span>
              </div>
              <p className="leading-relaxed">
                Khung giờ nhận hàng đã đi vào 30 phút cuối
                {evalResult.minutesUntilSlotEnd !== null &&
                evalResult.minutesUntilSlotEnd !== undefined
                  ? ` (còn ${Math.max(0, evalResult.minutesUntilSlotEnd)} phút đến hết khung giờ)`
                  : ''}
                . Việc hủy sát giờ khiến cửa hàng khó kịp tìm người giải cứu thay thế.
              </p>
              <div className="rounded-xl bg-white/80 px-3 py-2 font-bold text-crimson-800">
                Vi phạm hiện tại của bạn: {currentViolations}/3 lỗi trong 30 ngày. Tích lũy đủ 3 lỗi
                sẽ bị khóa tài khoản 7 ngày (BR-06)!
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">Lý do hủy đơn</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-800 focus:border-eco-600 focus:bg-white focus:outline-none"
            >
              {CANCEL_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {isLate && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-crimson-200 bg-crimson-50/50 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={acknowledgePenalty}
                onChange={(e) => setAcknowledgePenalty(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-crimson-300 text-crimson-600 focus:ring-crimson-500"
              />
              <span className="font-semibold">
                Tôi hiểu và chấp nhận bị ghi nhận +1 lỗi vi phạm LATE_CANCEL theo quy định BR-05.
              </span>
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-eco-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-eco-800"
          >
            Giữ lại đơn hàng
          </button>
          <button
            type="button"
            disabled={submitting || (isLate && !acknowledgePenalty)}
            onClick={handleConfirmCancel}
            className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${
              isLate
                ? 'bg-crimson-600 text-white hover:bg-crimson-700'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {submitting
              ? 'Đang hủy...'
              : isLate
                ? 'Chấp nhận phạt & Hủy đơn'
                : 'Xác nhận Hủy (0 lỗi)'}
          </button>
        </div>
      </div>
    </div>
  );
}
