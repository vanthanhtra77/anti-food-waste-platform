import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  Leaf,
  Package,
  Phone,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { merchantApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  playBeep,
} from '../../utils/format';

export default function CheckInScannerTab({ pendingOrders = [], onHandoverComplete }) {
  const toast = useToast();
  const [qrInput, setQrInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [verifiedData, setVerifiedData] = useState(null);
  const [lastCompleted, setLastCompleted] = useState(null);

  const pendingWithTokens = useMemo(
    () => pendingOrders.filter((o) => o.order_status === 'PENDING'),
    [pendingOrders]
  );

  const handleStep1Verify = async (e) => {
    if (e) e.preventDefault();
    const token = qrInput.trim();
    if (!token) {
      toast.warning('Vui lòng dán hoặc quét chuỗi qr_token trước khi xác thực.');
      return;
    }
    setVerifying(true);
    setLastCompleted(null);
    try {
      const res = await merchantApi.verifyQr(token);
      playBeep('scan');
      setVerifiedData({
        ...res,
        qr_token: token,
      });
      toast.info(
        `Đã đối soát thành công đơn ${res.order?.order_code}. Trạng thái vẫn là PENDING — hãy thu tiền COD trước khi bấm Bước 2!`,
        'Bước 1: Xác thực QR hợp lệ'
      );
    } catch (err) {
      setVerifiedData(null);
      toast.error(err);
    } finally {
      setVerifying(false);
    }
  };

  const handleStep2ConfirmHandover = async () => {
    if (!verifiedData?.order?.id) return;
    setConfirming(true);
    try {
      const res = await merchantApi.confirmHandover(verifiedData.order.id, {
        qr_token: verifiedData.qr_token,
        cod_collected: true,
      });
      playBeep('success');
      const savedKg = Number(res?.order_saved_kg ?? verifiedData.order?.order_saved_kg ?? 0);
      toast.success(
        `Bàn giao thành công! +${savedKg.toFixed(2)} kg thực phẩm đã được giải cứu (COD: ${formatCurrency(
          verifiedData.cod_amount_due ?? verifiedData.order?.total_amount
        )}).`,
        'Hoàn tất đơn hàng COMPLETED'
      );
      setLastCompleted({
        order_code: verifiedData.order.order_code,
        saved_kg: savedKg,
        total_amount: verifiedData.cod_amount_due ?? verifiedData.order.total_amount,
      });
      setVerifiedData(null);
      setQrInput('');
      if (onHandoverComplete) await onHandoverComplete();
    } catch (err) {
      toast.error(err);
    } finally {
      setConfirming(false);
    }
  };

  const handleQuickPickOrder = (orderId) => {
    const found = pendingWithTokens.find((o) => String(o.id) === String(orderId));
    if (!found) return;
    if (found.qr_token) {
      setQrInput(found.qr_token);
      toast.info(`Đã điền sẵn qr_token của đơn ${found.order_code} (${found.customer_name}).`);
    } else {
      toast.info(
        `Đơn ${found.order_code} không kèm sẵn qr_token trên POS vì bảo mật — hãy copy qr_token từ màn hình Vé QR của khách hàng và dán vào ô bên dưới.`
      );
    }
  };

  const order = verifiedData?.order;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Scanner Viewfinder & Token Input */}
      <div className="space-y-4 lg:col-span-6">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                CheckInScannerUI · Đối soát QR 2 bước (BR-08)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Bước 1: Xác thực HMAC-SHA256 (Giữ PENDING) → Bước 2: Thu tiền COD & Bàn giao
              </p>
            </div>
            <span className="rounded-lg bg-eco-50 px-2.5 py-1 font-mono text-[11px] font-bold text-eco-800 border border-eco-200">
              HMAC-SHA256
            </span>
          </div>

          {/* Animated POS Viewfinder */}
          <div className="relative mt-4 flex h-52 flex-col items-center justify-center overflow-hidden rounded-2xl border-4 border-slate-800 bg-slate-900 shadow-inner">
            <div className="relative flex h-36 w-36 items-center justify-center rounded-2xl border-2 border-dashed border-emerald-400/60">
              <div className="absolute -left-1 -top-1 h-5 w-5 rounded-tl-lg border-l-4 border-t-4 border-emerald-400" />
              <div className="absolute -right-1 -top-1 h-5 w-5 rounded-tr-lg border-r-4 border-t-4 border-emerald-400" />
              <div className="absolute -bottom-1 -left-1 h-5 w-5 rounded-bl-lg border-b-4 border-l-4 border-emerald-400" />
              <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-br-lg border-b-4 border-r-4 border-emerald-400" />
              <div className="animate-scan-laser absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_10px_#34d399]" />
              <QrCode className="h-12 w-12 text-emerald-400/25" />
            </div>
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-black/50 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Máy quét POS sẵn sàng nhận chuỗi qr_token</span>
            </div>
          </div>

          {/* Demo Quick-Pick Pending Orders */}
          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Sparkles className="h-3.5 w-3.5 text-urgent-500" />
              <span>Danh sách đơn PENDING của cửa hàng (Hỗ trợ demo nhanh):</span>
            </label>
            <select
              defaultValue=""
              onChange={(e) => handleQuickPickOrder(e.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-eco-600 focus:outline-none"
            >
              <option value="">-- {pendingWithTokens.length} đơn đang chờ nhận tại quầy --</option>
              {pendingWithTokens.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_code} · {o.customer_name || 'Khách hàng'} · {o.quantity}×{' '}
                  {o.product_name} ({formatCurrency(o.total_amount)}){' '}
                  {o.qr_token ? '[Có sẵn QR Token]' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Token Input & Step 1 Submit */}
          <form onSubmit={handleStep1Verify} className="mt-4 space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700">
                Dán hoặc quét chuỗi <code className="rounded bg-slate-100 px-1">qr_token</code> từ
                Vé khách hàng
              </label>
              <textarea
                rows={3}
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Dán chuỗi qr_token dạng base64url.hmac_hex tại đây..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800 focus:border-eco-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-eco-500/20"
              />
            </div>

            <button
              type="submit"
              disabled={verifying}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              <ScanLine className="h-4 w-4 text-emerald-400" />
              <span>
                {verifying ? 'Đang giải mã & đối soát...' : 'Bước 1: Xác thực QR & Xem đối soát'}
              </span>
            </button>
          </form>
        </div>

        {/* Last Handover Celebration Banner */}
        {lastCompleted && (
          <div className="flex items-center gap-3 rounded-2xl border border-eco-300 bg-eco-50 p-4 text-eco-900 shadow-sm">
            <CheckCircle2 className="h-6 w-6 shrink-0 text-eco-600" />
            <div className="text-xs">
              <p className="font-extrabold text-eco-800">
                Đã hoàn tất bàn giao đơn {lastCompleted.order_code}!
              </p>
              <p className="mt-0.5">
                Đã thu <strong>{formatCurrency(lastCompleted.total_amount)}</strong> COD và giải cứu{' '}
                <strong>+{lastCompleted.saved_kg.toFixed(2)} kg</strong> thực phẩm (chuyển{' '}
                <code>reserved_stock → sold_stock</code>).
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Right: Step 1 Verification Preview Card & Step 2 Handover Confirmation */}
      <div className="lg:col-span-6">
        {!order ? (
          <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-200 bg-white/70 p-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <ShieldCheck className="h-8 w-8" />
            </div>
            <h4 className="mt-4 text-sm font-extrabold text-slate-800">
              Khung đối soát Bước 1 & Xác nhận Bước 2
            </h4>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
              Sau khi thu ngân quét mã QR ở Bước 1, thông tin khách hàng, món ăn và số tiền COD cần
              thu sẽ hiển thị tại đây. Đơn hàng vẫn được giữ ở trạng thái <strong>PENDING</strong>{' '}
              để chống quét nhầm cho đến khi bấm xác nhận ở Bước 2.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-3xl border-2 border-eco-500 bg-white shadow-xl">
            {/* Explicit Pending Anti-Misscan Banner */}
            <div className="flex items-center justify-between gap-2 bg-amber-500 px-5 py-3 text-slate-950">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Trạng thái vẫn là PENDING — Chưa hoàn tất (Chống quét nhầm)</span>
              </div>
              <button
                type="button"
                onClick={() => setVerifiedData(null)}
                className="rounded-lg bg-black/10 p-1 hover:bg-black/20"
                title="Hủy đối soát"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Order Code & Verified Badge */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Mã đơn hàng hợp lệ
                  </span>
                  <h4 className="font-mono text-xl font-black text-slate-900">
                    {order.order_code}
                  </h4>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-eco-200 bg-eco-50 px-3 py-1 text-xs font-extrabold text-eco-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-eco-600" />
                  Chữ ký HMAC hợp lệ · Đúng chi nhánh
                </span>
              </div>

              {/* Customer & Slot Details */}
              <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
                <div className="flex items-center gap-2.5">
                  <User className="h-4 w-4 text-eco-700" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Khách hàng</div>
                    <div className="font-extrabold text-slate-900">
                      {order.customer_name || 'Khách hàng'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 text-eco-700" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Số điện thoại
                    </div>
                    <div className="font-bold text-slate-800">{order.customer_phone || '—'}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 text-urgent-600" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Khung giờ nhận
                    </div>
                    <div className="font-bold text-slate-800">
                      {order.slot_start && order.slot_end
                        ? `${formatTimeHM(order.slot_start)} — ${formatTimeHM(order.slot_end)}`
                        : 'Hợp lệ'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 text-slate-500" />
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Hạn chót vé
                    </div>
                    <div className="font-bold text-slate-800">
                      {formatDateTimeVN(order.expires_at)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Food Item to Hand Over */}
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-eco-50 text-eco-700">
                    <Package className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {order.quantity} × {order.product_name}
                    </div>
                    <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-eco-700">
                      <Leaf className="h-3.5 w-3.5" />
                      <span>Khối lượng cứu sống: {formatWeightKg(order.order_saved_kg)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* COD Amount Highlight Box */}
              <div className="rounded-2xl border-2 border-eco-600 bg-eco-50 p-4 text-center">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-eco-800">
                  <Banknote className="h-4 w-4" />
                  <span>Số tiền mặt COD cần thu tại quầy</span>
                </div>
                <div className="mt-1 text-3xl font-black text-eco-800 tabular-nums">
                  {formatCurrency(verifiedData.cod_amount_due ?? order.total_amount)}
                </div>
              </div>

              {/* Step 2 Confirm Button */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={confirming}
                  onClick={handleStep2ConfirmHandover}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-eco-700 py-4 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-eco-700/25 transition hover:bg-eco-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  <span>
                    {confirming
                      ? 'Đang hoàn tất bàn giao...'
                      : 'Bước 2: Xác nhận Đã thu tiền COD & Bàn giao'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setVerifiedData(null)}
                  className="w-full rounded-xl border border-slate-200 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Quay lại / Quét vé khác (Giữ đơn PENDING)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
