import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Gift,
  Leaf,
  MapPin,
  ShieldCheck,
  Store,
  X,
  XCircle,
} from 'lucide-react';
import { useServerClock } from '../../hooks/useServerClock';
import { useToast } from '../../context/ToastContext';
import {
  formatCountdown,
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  getRemainingSeconds,
  ORDER_STATUS_META,
} from '../../utils/format';

export default function QrTicketModal({ ticket, onClose, onRequestCancel }) {
  const { nowMs } = useServerClock();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [showBackupCode, setShowBackupCode] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const order = ticket?.order || ticket;
  const qrToken = ticket?.qr_token || order?.qr_token || '';
  const remaining = getRemainingSeconds(order?.expires_at, nowMs);
  const statusMeta = ORDER_STATUS_META[order?.order_status] || ORDER_STATUS_META.PENDING;
  const isFreeRescue = Boolean(order?.is_free_rescue || Number(order?.total_amount ?? 0) === 0);

  const hasValidCoords =
    order?.store_latitude !== null &&
    order?.store_latitude !== undefined &&
    order?.store_longitude !== null &&
    order?.store_longitude !== undefined &&
    Number.isFinite(Number(order.store_latitude)) &&
    Number.isFinite(Number(order.store_longitude)) &&
    Number(order.store_latitude) !== 0 &&
    Number(order.store_longitude) !== 0;
  const lat = Number(order?.store_latitude);
  const lng = Number(order?.store_longitude);

  const mapsUrl = hasValidCoords
    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        order?.store_address || order?.store_name || 'TP. Quy Nhơn'
      )}`;

  const handleCopyToken = async () => {
    if (!qrToken) return;
    try {
      await navigator.clipboard.writeText(qrToken);
      setCopied(true);
      toast.success('Đã sao chép mã đối soát dự phòng.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.warning(
        'Trình duyệt không cho phép sao chép tự động, vui lòng chọn và sao chép thủ công.'
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-ticket-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* Top Ticket Header */}
        <div
          className={`flex items-center justify-between px-6 py-4 text-white ${
            isFreeRescue
              ? 'bg-gradient-to-r from-emerald-800 to-teal-600'
              : 'bg-gradient-to-r from-eco-800 to-eco-600'
          }`}
        >
          <div>
            <div className="flex items-center gap-2">
              {isFreeRescue ? (
                <Gift className="h-4 w-4 text-emerald-200" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-200" />
              )}
              <span className="text-xs font-semibold text-emerald-100">
                {isFreeRescue
                  ? 'Vé Nhận Suất Giải Cứu 0đ Cộng Đồng'
                  : 'Vé Nhận Hàng Điện Tử Xác Thực'}
              </span>
            </div>
            <h3
              id="qr-ticket-modal-title"
              className="mt-0.5 font-mono text-lg font-black tracking-wide"
            >
              {order?.order_code}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/15 p-2 text-white transition hover:bg-white/25"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Store info & status */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                <Store className="h-4 w-4 text-eco-700" />
                <span>{order?.store_name}</span>
              </div>
              {order?.store_address && (
                <p className="mt-0.5 flex items-start gap-1 text-xs text-slate-500">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{order.store_address}</span>
                </p>
              )}
            </div>
            <span
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
          </div>

          {/* Real Scannable QR Code Container */}
          <div
            className={`flex flex-col items-center rounded-3xl border-2 border-dashed p-5 ${
              isFreeRescue ? 'border-teal-200 bg-emerald-50/50' : 'border-eco-200 bg-eco-50/40'
            }`}
          >
            {qrToken ? (
              <div className="rounded-2xl bg-white p-4 shadow-md ring-1 ring-slate-200">
                <QRCodeSVG
                  value={qrToken}
                  size={200}
                  level="M"
                  includeMargin={false}
                  fgColor="#0f172a"
                />
              </div>
            ) : (
              <div className="flex h-48 w-48 items-center justify-center rounded-2xl bg-slate-100 text-xs text-slate-500">
                Không có mã QR khả dụng
              </div>
            )}

            <p className="mt-3 text-center text-xs font-medium text-slate-600">
              {isFreeRescue
                ? 'Xuất trình mã QR này cho nhân viên tại quầy để nhận suất ăn miễn phí 0đ.'
                : 'Xuất trình mã QR này cho nhân viên tại quầy để đối soát và thanh toán trực tiếp.'}
            </p>

            {/* Collapsible Backup Code Box */}
            {qrToken && (
              <div className="mt-3 w-full">
                <button
                  type="button"
                  onClick={() => setShowBackupCode((v) => !v)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  <span>Mã đối soát dự phòng (nhập tay tại quầy)</span>
                  {showBackupCode ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                {showBackupCode && (
                  <div className="mt-2 rounded-xl border border-slate-200 bg-white p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Dùng khi camera quầy không quét được mã QR
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyToken}
                        className="inline-flex items-center gap-1 rounded-lg bg-eco-700 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-eco-800"
                      >
                        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        <span>{copied ? 'Đã sao chép' : 'Sao chép mã'}</span>
                      </button>
                    </div>
                    <p className="mt-1.5 break-all rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 select-all">
                      {qrToken}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Expiration Countdown */}
          {order?.order_status === 'PENDING' && (
            <div
              className={`flex items-center justify-between rounded-2xl border px-4 py-3 ${
                remaining < 1800
                  ? 'border-crimson-200 bg-crimson-50 text-crimson-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0" />
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                    Hiệu lực vé còn lại
                  </div>
                  <div className="text-xs opacity-90">
                    Hạn chót nhận món: {formatDateTimeVN(order.expires_at)}
                  </div>
                </div>
              </div>
              <div className="font-mono text-xl font-black tabular-nums">
                {remaining > 0 ? formatCountdown(remaining) : 'ĐÃ QUÁ HẠN'}
              </div>
            </div>
          )}

          {/* Payment Summary */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Món ăn giải cứu</span>
              <span className="font-bold text-slate-900">
                {order?.quantity} × {order?.product_name}
              </span>
            </div>
            {order?.slot_start && order?.slot_end && (
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Khung giờ hẹn lấy</span>
                <span className="font-bold text-slate-800">
                  {formatTimeHM(order.slot_start)} — {formatTimeHM(order.slot_end)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Thực phẩm giải cứu</span>
              <span className="inline-flex items-center gap-1 font-bold text-eco-700">
                <Leaf className="h-3.5 w-3.5" />
                {formatWeightKg(order?.order_saved_kg)}
              </span>
            </div>
            <div className="border-t border-slate-200 pt-2 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-800">
                {isFreeRescue ? 'Chi phí tại quầy' : 'Thanh toán tại quầy'}
              </span>
              {isFreeRescue ? (
                <span className="text-base font-black text-teal-700">
                  0đ — Suất giải cứu cộng đồng (Miễn phí)
                </span>
              ) : (
                <span className="text-lg font-black text-eco-700">
                  {formatCurrency(order?.total_amount)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4">
          <a
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-eco-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Chỉ đường Google Maps</span>
          </a>

          <div className="flex items-center gap-2">
            {order?.order_status === 'PENDING' && onRequestCancel && (
              <button
                type="button"
                disabled={remaining <= 0}
                title={
                  remaining <= 0
                    ? 'Đơn đã quá hạn nhận — vui lòng làm mới trạng thái đơn'
                    : 'Hủy đơn hàng này'
                }
                onClick={() => onRequestCancel(order)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-crimson-200 bg-crimson-50 px-3.5 py-2.5 text-xs font-bold text-crimson-700 transition hover:bg-crimson-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Hủy đơn này</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
