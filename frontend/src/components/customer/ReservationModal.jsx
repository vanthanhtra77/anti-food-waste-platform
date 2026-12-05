import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Lock,
  MapPin,
  Minus,
  Package,
  Plus,
  ShieldAlert,
  Star,
  Store,
  X,
} from 'lucide-react';
import { discoveryApi, ordersApi } from '../../api/endpoints';
import { createIdempotencyKey } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useServerClock } from '../../hooks/useServerClock';
import CountdownBadge from '../CountdownBadge';
import {
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  getProductImage,
} from '../../utils/format';

export default function ReservationModal({ product, onClose, onReserved }) {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const { nowMs } = useServerClock();

  const [detail, setDetail] = useState(product);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [step, setStep] = useState(1);
  const [quantity, setQuantity] = useState(1);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // One stable idempotency key per reservation modal submission intent
  const idempotencyKeyRef = useRef(createIdempotencyKey());

  useEffect(() => {
    let active = true;
    async function loadDetail() {
      setLoadingDetail(true);
      try {
        const fresh = await discoveryApi.getProductById(product.id);
        if (active && fresh) {
          setDetail(fresh);
          const slots = fresh.pickup_slots || [];
          const firstOpen = slots.find((s) => Number(s.current_orders) < Number(s.max_orders));
          if (firstOpen) setSelectedSlotId(Number(firstOpen.id));
        }
      } catch {
        // Fallback to list item data if detail request fails
        const slots = product.pickup_slots || [];
        const firstOpen = slots.find((s) => Number(s.current_orders) < Number(s.max_orders));
        if (active && firstOpen) setSelectedSlotId(Number(firstOpen.id));
      } finally {
        if (active) setLoadingDetail(false);
      }
    }
    loadDetail();
    return () => {
      active = false;
    };
  }, [product]);

  const maxQty = Math.min(5, Math.max(1, Number(detail?.available_stock || 1)));
  const slots = useMemo(() => detail?.pickup_slots || [], [detail]);
  const selectedSlot = useMemo(
    () => slots.find((s) => Number(s.id) === Number(selectedSlotId)) || null,
    [slots, selectedSlotId]
  );

  const activePending = Number(user?.active_pending_orders ?? 0);
  const isLocked = Boolean(user?.is_locked);
  const reachedMaxPending = activePending >= 2;

  const totalAmount = Number(detail?.discount_price || 0) * quantity;
  const savedKg = Number(detail?.unit_weight_kg || 0) * quantity;

  const handleConfirmReserve = async () => {
    if (!selectedSlot) {
      toast.warning('Vui lòng chọn khung giờ nhận hàng trước khi xác nhận.');
      setStep(2);
      return;
    }

    setSubmitting(true);
    try {
      const result = await ordersApi.reserve(
        {
          product_id: detail.id,
          pickup_slot_id: selectedSlot.id,
          quantity,
        },
        idempotencyKeyRef.current
      );
      await refreshProfile();
      toast.success(
        `Đặt giữ thành công ${quantity} suất "${detail.name}"! Vé QR của bạn đã sẵn sàng.`,
        'Giữ chỗ thành công'
      );
      onReserved(result);
    } catch (err) {
      // Regenerate key after terminal error so user can retry with adjusted params
      idempotencyKeyRef.current = createIdempotencyKey();
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-eco-700 px-6 py-4 text-white">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">
                Bước {step}/3
              </span>
              <span className="text-xs text-emerald-100">Đặt giữ chỗ nguyên tử · COD tại quầy</span>
            </div>
            <h3 className="mt-1 text-base font-extrabold tracking-tight">
              {step === 1 && 'Chọn số lượng phần ăn giải cứu'}
              {step === 2 && 'Chọn khung giờ đến lấy (Pickup Slot)'}
              {step === 3 && 'Xác nhận đặt giữ & Thanh toán COD'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/10 p-2 text-white transition hover:bg-white/20"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Progress Indicator */}
        <div className="grid grid-cols-3 gap-2 border-b border-slate-100 bg-slate-50 px-6 py-2.5 text-xs">
          {[
            { num: 1, label: '1. Số lượng' },
            { num: 2, label: '2. Khung giờ' },
            { num: 3, label: '3. Xác nhận COD' },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => s.num < step && setStep(s.num)}
              className={`rounded-xl px-2 py-1.5 text-center font-bold transition ${
                step === s.num
                  ? 'bg-eco-700 text-white shadow-sm'
                  : step > s.num
                    ? 'bg-eco-100 text-eco-800 hover:bg-eco-200'
                    : 'bg-white text-slate-400'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* BR-06 / BR-01 Account Guards */}
          {isLocked && (
            <div className="flex items-start gap-3 rounded-2xl border border-crimson-200 bg-crimson-50 p-4 text-xs text-crimson-800">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-crimson-600" />
              <div>
                <p className="font-extrabold">Tài khoản đang bị tạm khóa đặt giữ (BR-06)</p>
                <p className="mt-1 leading-relaxed">
                  Bạn đã tích lũy <strong>{user.active_violations_30d}/3 lỗi</strong> vi phạm trong
                  30 ngày. Thời hạn mở khóa: <strong>{formatDateTimeVN(user.penalty_until)}</strong>
                  . (Bạn vẫn có thể bấm xác nhận để kiểm thử phản hồi lỗi HTTP 403 từ Backend).
                </p>
              </div>
            </div>
          )}

          {!isLocked && reachedMaxPending && (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-urgent-600" />
              <div>
                <p className="font-extrabold">Đã đạt giới hạn 2/2 đơn PENDING đồng thời (BR-01)</p>
                <p className="mt-1 leading-relaxed">
                  Vui lòng nhận món tại quầy hoặc hủy bớt đơn cũ trước khi đặt thêm để nhường cơ hội
                  cho cộng đồng.
                </p>
              </div>
            </div>
          )}

          {/* Product Mini Summary Card */}
          <div className="flex gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <img
              src={getProductImage(detail)}
              alt={detail.name}
              className="h-20 w-20 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                <Store className="h-3.5 w-3.5 text-eco-600" />
                <span className="truncate">{detail.store_name}</span>
                {detail.reviews?.avg_rating !== null &&
                  detail.reviews?.avg_rating !== undefined && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                      <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                      {Number(detail.reviews.avg_rating).toFixed(1)} ({detail.reviews.review_count})
                    </span>
                  )}
              </div>
              <h4 className="mt-0.5 line-clamp-2 text-sm font-extrabold text-slate-900">
                {detail.name}
              </h4>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="text-sm font-black text-eco-700">
                  {formatCurrency(detail.discount_price)}
                </span>
                <span className="text-xs text-slate-400 line-through">
                  {formatCurrency(detail.original_price)}
                </span>
                <CountdownBadge expiryTime={detail.expiry_time} nowMs={nowMs} compact />
              </div>
            </div>
          </div>

          {/* STEP 1: Quantity & Safety Info */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      Số lượng muốn đặt giữ
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Tồn kho khả dụng:{' '}
                      <strong className="text-eco-700">{detail.available_stock} suất</strong> · Tối
                      đa 5 suất/đơn (BR-01)
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={quantity <= 1}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-8 text-center text-lg font-black tabular-nums text-slate-900">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                      disabled={quantity >= maxQty}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-eco-600 bg-eco-600 text-white transition hover:bg-eco-700 disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="font-bold text-slate-700">Điều kiện bảo quản</div>
                  <p className="mt-1 text-slate-600">
                    {detail.storage_condition || 'Theo tiêu chuẩn cửa hàng'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="font-bold text-slate-700">Cảnh báo dị ứng (Allergens)</div>
                  <p className="mt-1 text-slate-600">
                    {detail.allergen_info || 'Không có thông tin dị ứng đặc biệt'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-eco-50 px-4 py-3 text-xs text-eco-900">
                <span className="font-semibold">Tác động môi trường ước tính cho đơn này:</span>
                <span className="font-extrabold">
                  {formatWeightKg(savedKg)} thực phẩm · {(savedKg * 2.5).toFixed(2)} kg CO₂e
                </span>
              </div>
            </div>
          )}

          {/* STEP 2: Pickup Slot Selection */}
          {step === 2 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-bold text-slate-800">
                  Chọn khung giờ đến quầy nhận món hôm nay:
                </span>
                <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-medium">
                  Cut-off: trước đóng cửa {detail.cut_off_minutes || 45} phút
                </span>
              </div>

              {loadingDetail ? (
                <div className="space-y-2.5">
                  {[1, 2].map((i) => (
                    <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />
                  ))}
                </div>
              ) : slots.length === 0 ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center text-xs text-amber-900">
                  <CalendarClock className="mx-auto mb-2 h-6 w-6 text-urgent-600" />
                  <p className="font-bold">
                    Hiện chưa có khung giờ nhận hàng phù hợp cho sản phẩm này.
                  </p>
                  <p className="mt-1 text-amber-800">
                    Cửa hàng cần thiết lập Pickup Slot còn chỗ và kết thúc trước hạn sử dụng sản
                    phẩm.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {slots.map((slot) => {
                    const remainingCapacity = Math.max(
                      0,
                      Number(slot.max_orders) - Number(slot.current_orders)
                    );
                    const isFull = remainingCapacity <= 0;
                    const isSelected = Number(selectedSlotId) === Number(slot.id);
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={isFull}
                        onClick={() => setSelectedSlotId(Number(slot.id))}
                        className={`flex w-full items-center justify-between rounded-2xl border p-4 text-left transition-all ${
                          isFull
                            ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-60'
                            : isSelected
                              ? 'border-eco-600 bg-eco-50/70 ring-2 ring-eco-600/20'
                              : 'border-slate-200 bg-white hover:border-eco-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                              isSelected
                                ? 'border-eco-700 bg-eco-700 text-white'
                                : 'border-slate-300'
                            }`}
                          >
                            {isSelected && <CheckCircle2 className="h-3.5 w-3.5" />}
                          </div>
                          <div>
                            <div className="text-sm font-extrabold text-slate-900">
                              {formatTimeHM(slot.slot_start)} — {formatTimeHM(slot.slot_end)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Hủy miễn phí trước{' '}
                              {formatTimeHM(new Date(Date.parse(slot.slot_end) - 30 * 60000))}{' '}
                              (BR-05)
                            </div>
                          </div>
                        </div>

                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            isFull
                              ? 'bg-crimson-100 text-crimson-700'
                              : remainingCapacity <= 2
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-eco-100 text-eco-800'
                          }`}
                        >
                          {isFull ? 'Hết chỗ' : `Còn ${remainingCapacity}/${slot.max_orders} chỗ`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: Confirmation & COD Commitment */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Cửa hàng nhận món</span>
                  <span className="font-bold text-slate-900">{detail.store_name}</span>
                </div>
                {detail.store_address && (
                  <div className="flex items-start justify-between gap-4">
                    <span className="shrink-0 text-slate-500">Địa chỉ</span>
                    <span className="text-right font-medium text-slate-700 flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-eco-600" />
                      {detail.store_address}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Khung giờ nhận hàng</span>
                  <span className="font-bold text-eco-800">
                    {selectedSlot
                      ? `${formatTimeHM(selectedSlot.slot_start)} — ${formatTimeHM(selectedSlot.slot_end)}`
                      : 'Chưa chọn'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Số lượng & Khối lượng</span>
                  <span className="font-bold text-slate-900">
                    {quantity} suất · {formatWeightKg(savedKg)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Hạn mức đơn đang giữ (BR-01)</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-extrabold ${
                      reachedMaxPending
                        ? 'bg-crimson-100 text-crimson-700'
                        : 'bg-eco-100 text-eco-800'
                    }`}
                  >
                    {activePending}/2 đơn PENDING
                  </span>
                </div>
                <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-800">
                    Tổng tiền thanh toán COD tại quầy
                  </span>
                  <span className="text-lg font-black text-eco-700">
                    {formatCurrency(totalAmount)}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-urgent-600" />
                <div className="leading-relaxed">
                  <strong>Cam kết chống lãng phí (BR-05 & BR-06):</strong> Sau khi đặt giữ, tồn kho
                  sẽ được khóa riêng cho bạn. Nếu không đến nhận quá 15 phút sau khung giờ hẹn
                  (No-Show) hoặc hủy muộn trong vòng 30 phút cuối, hệ thống sẽ ghi nhận +1 lỗi vi
                  phạm. Tích lũy 3 lỗi trong 30 ngày sẽ khóa quyền đặt giữ 7 ngày.
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Quay lại</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100"
            >
              Đóng
            </button>
          )}

          {step < 3 ? (
            <button
              type="button"
              disabled={step === 2 && !selectedSlot}
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-eco-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Tiếp tục</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !selectedSlot}
              onClick={handleConfirmReserve}
              className="inline-flex items-center gap-2 rounded-xl bg-eco-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-eco-700/20 transition hover:bg-eco-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Package className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Đang khóa tồn kho...'
                  : `Xác nhận Đặt giữ (${formatCurrency(totalAmount)} COD)`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
