import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { ordersApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useServerClock } from '../../hooks/useServerClock';
import { evaluateCancellationPenalty, formatDateTimeVN, formatTimeHM } from '../../utils/format';

const CANCEL_REASONS = [
  'Có việc bận đột xuất không thể qua nhận đúng giờ',
  'Trùng lịch học / lịch làm việc',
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

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const evalResult = evaluateCancellationPenalty(order?.slot_end, nowMs);
  const isLate =
    typeof order?.will_incur_late_penalty === 'boolean' && !order?.slot_end
      ? order.will_incur_late_penalty
      : evalResult.isLate;

  const currentViolations = Number(user?.active_violations_30d ?? 0);

  const handleConfirmCancel = async () => {
    if (isLate && !acknowledgePenalty) {
      toast.warning('Vui lòng đánh dấu xác nhận trước khi hủy đơn sát giờ.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await ordersApi.cancelOrder(order.id, reason);
      await refreshProfile();
      if (res?.penalty_applied) {
        toast.warning(
          res?.penalty_locked_until
            ? `Đơn ${order.order_code} đã được hủy sát giờ. Do đã đủ 3 lần trong 30 ngày, tài khoản tạm hạn chế đặt giữ đến ${formatDateTimeVN(
                res.penalty_locked_until
              )}.`
            : `Đơn ${order.order_code} đã được hủy sát giờ và ghi nhận 1 lần lưu ý trong 30 ngày.`,
          'Đã hủy đơn sát giờ'
        );
      } else {
        toast.success(
          `Đã hủy đơn ${order.order_code} miễn phí. Suất ăn đã được hoàn lại lên kệ để người khác kịp giải cứu.`,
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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm"
    >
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
              <h3 id="cancel-order-modal-title" className="text-base font-extrabold">
                {isLate ? 'Lưu ý hủy đơn sát giờ nhận' : 'Xác nhận hủy đơn hàng'}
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
                <span>Hủy miễn phí — Không bị ghi nhận vi phạm</span>
              </div>
              <p className="leading-relaxed">
                Hiện vẫn còn hơn 30 phút trước khi kết thúc khung giờ nhận hàng
                {evalResult.freeDeadlineMs
                  ? ` (hạn hủy miễn phí: ${formatTimeHM(evalResult.freeDeadlineMs)})`
                  : ''}
                . Số suất bạn đã giữ sẽ được hoàn lại lên kệ để người khác kịp giải cứu.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-crimson-300 bg-crimson-50 p-4 text-xs text-crimson-900 space-y-2">
              <div className="flex items-center gap-2 font-extrabold text-crimson-700 text-sm">
                <AlertTriangle className="h-4 w-4 text-crimson-600" />
                <span>Đang trong 30 phút cuối — Sẽ tính là 1 lần hủy sát giờ</span>
              </div>
              <p className="leading-relaxed">
                {evalResult.minutesUntilSlotEnd !== null &&
                evalResult.minutesUntilSlotEnd !== undefined &&
                evalResult.minutesUntilSlotEnd <= 0 ? (
                  <>
                    <strong>Khung giờ nhận hàng đã kết thúc.</strong> Việc hủy lúc này khiến cửa
                    hàng không kịp chia sẻ suất ăn cho người khác.
                  </>
                ) : (
                  <>
                    Khung giờ nhận hàng chỉ còn{' '}
                    {evalResult.minutesUntilSlotEnd !== null &&
                    evalResult.minutesUntilSlotEnd !== undefined
                      ? `khoảng ${evalResult.minutesUntilSlotEnd} phút nữa là kết thúc`
                      : 'ít thời gian'}
                    . Việc hủy sát giờ khiến cửa hàng rất khó tìm người nhận thay thế kịp lúc.
                  </>
                )}
              </p>
              <div className="rounded-xl bg-white/80 px-3 py-2 font-bold text-crimson-800">
                Lịch sử 30 ngày gần đây của bạn: {currentViolations}/3 lần lưu ý. Khi đủ 3 lần trong
                30 ngày, quyền đặt giữ sẽ tạm hạn chế 7 ngày.
              </div>
              {currentViolations >= 2 && (
                <div className="rounded-xl border border-crimson-400 bg-crimson-600 px-3 py-2.5 text-xs font-extrabold text-white shadow-sm">
                  Cảnh báo nghiêm trọng: Bạn hiện đã có {currentViolations}/3 lần vi phạm. Xác nhận
                  hủy sát giờ đơn này sẽ chạm mốc 3/3 và lập tức tạm hạn chế quyền đặt giữ của tài
                  khoản trong 7 ngày!
                </div>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="cancel-order-reason"
              className="mb-1.5 block text-xs font-bold text-slate-700"
            >
              Lý do hủy đơn
            </label>
            <select
              id="cancel-order-reason"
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
                Tôi hiểu quy định hạn chế lãng phí và xác nhận hủy đơn sát giờ.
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
            {submitting ? 'Đang hủy...' : isLate ? 'Xác nhận hủy sát giờ' : 'Xác nhận hủy miễn phí'}
          </button>
        </div>
      </div>
    </div>
  );
}
