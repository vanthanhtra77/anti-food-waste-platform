import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Gift,
  HeartHandshake,
  Lock,
  MapPin,
  Minus,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Store,
  X,
} from 'lucide-react';
import { discoveryApi, ordersApi } from '../../api/endpoints';
import { createIdempotencyKey, extractApiError } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useServerClock } from '../../hooks/useServerClock';
import CountdownBadge from '../CountdownBadge';
import {
  computeLiveRescuePricing,
  formatCurrency,
  formatDateTimeVN,
  formatTimeHM,
  formatWeightKg,
  getProductImage,
  handleFoodImageError,
  parseDateMs,
} from '../../utils/format';

export default function ReservationModal({ product, onClose, onReserved }) {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { nowMs } = useServerClock();

  const [detail, setDetail] = useState(product);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [refreshingDetail, setRefreshingDetail] = useState(false);
  const [step, setStep] = useState(1);
  const [quantity, setQuantity] = useState(1);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState(null);

  // One stable idempotency key per reservation modal submission intent
  const idempotencyKeyRef = useRef(createIdempotencyKey());

  const fetchFreshProduct = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) {
        setLoadingDetail(true);
      } else {
        setRefreshingDetail(true);
      }
      try {
        const fresh = await discoveryApi.getProductById(product.id);
        if (fresh) {
          setDetail(fresh);
          const freshMaxQty = Math.min(
            Number(fresh.max_quantity_per_order || (fresh.is_free_rescue ? 2 : 5)),
            Math.max(1, Number(fresh.available_stock || 1))
          );
          setQuantity((prev) => Math.min(prev, freshMaxQty));
          const slots = fresh.pickup_slots || [];
          const stillValid = slots.find(
            (s) =>
              Number(s.id) === Number(selectedSlotId) &&
              Number(s.current_orders) < Number(s.max_orders)
          );
          if (!stillValid) {
            const firstOpen = slots.find((s) => Number(s.current_orders) < Number(s.max_orders));
            setSelectedSlotId(firstOpen ? Number(firstOpen.id) : null);
          }
          if (!silent) {
            setInlineError(null);
            toast.info('Đã cập nhật tồn kho, giá ưu đãi và khung giờ mới nhất.');
          }
        }
      } catch {
        const slots = product.pickup_slots || [];
        const firstOpen = slots.find((s) => Number(s.current_orders) < Number(s.max_orders));
        if (firstOpen) setSelectedSlotId(Number(firstOpen.id));
      } finally {
        setLoadingDetail(false);
        setRefreshingDetail(false);
      }
    },
    [product, selectedSlotId, toast]
  );

  useEffect(() => {
    fetchFreshProduct({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const livePricing = useMemo(() => computeLiveRescuePricing(detail, nowMs), [detail, nowMs]);
  const effectivePrice = livePricing.effective_price;
  const isFreeRescue = livePricing.is_free_rescue;
  const extraMarkdownPercent = livePricing.extra_markdown_percent;
  const perOrderLimit = livePricing.max_quantity_per_order;
  const maxQty = Math.min(perOrderLimit, Math.max(1, Number(detail?.available_stock || 1)));
  const isOutOfStock = Number(detail?.available_stock ?? 0) <= 0;
  const isExpired = livePricing.remaining_seconds <= 0;
  const isInactive = Boolean(detail?.status && detail.status !== 'ACTIVE');

  useEffect(() => {
    setQuantity((prev) => Math.min(prev, maxQty));
  }, [maxQty]);

  const slots = useMemo(() => detail?.pickup_slots || [], [detail]);
  const selectedSlot = useMemo(
    () => slots.find((s) => Number(s.id) === Number(selectedSlotId)) || null,
    [slots, selectedSlotId]
  );

  const activePending = Number(user?.active_pending_orders ?? 0);
  const isLocked = Boolean(user?.is_locked);
  const reachedMaxPending = activePending >= 2;
  const isBlocked = isLocked || reachedMaxPending || isOutOfStock || isExpired || isInactive;

  const totalAmount = effectivePrice * quantity;
  const savedKg = Number(detail?.unit_weight_kg || 0) * quantity;

  const handleGoToOrders = () => {
    onClose();
    navigate('/orders');
  };

  const handleConfirmReserve = async () => {
    if (isBlocked) return;
    if (!selectedSlot) {
      toast.warning('Vui lòng chọn khung giờ nhận hàng trước khi xác nhận.');
      setStep(2);
      return;
    }

    setInlineError(null);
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
      const reservedIsFree = Boolean(result?.order?.is_free_rescue ?? isFreeRescue);
      toast.success(
        reservedIsFree
          ? `Đã giữ thành công ${quantity} suất 0đ "${detail.name}"! Vé QR của bạn đã sẵn sàng.`
          : `Đặt giữ thành công ${quantity} suất "${detail.name}"! Vé QR của bạn đã sẵn sàng.`,
        'Giữ suất thành công'
      );
      onReserved(result);
    } catch (err) {
      idempotencyKeyRef.current = createIdempotencyKey();
      const parsed = extractApiError(err);
      setInlineError(parsed);
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reservation-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b border-slate-100 px-5 py-3.5 text-white ${
            isFreeRescue
              ? 'bg-gradient-to-r from-emerald-700 to-teal-600'
              : 'bg-gradient-to-r from-eco-800 to-eco-600'
          }`}
        >
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">
                Bước {step}/3
              </span>
              <span className="text-xs text-emerald-100">
                {isFreeRescue
                  ? 'Suất giải cứu 0đ cộng đồng · Không cần thanh toán'
                  : 'Đặt giữ trực tuyến · Thanh toán tại quầy khi nhận'}
              </span>
            </div>
            <h3
              id="reservation-modal-title"
              className="mt-1 text-base font-extrabold tracking-tight"
            >
              {step === 1 && 'Chọn số lượng suất ăn giải cứu'}
              {step === 2 && 'Chọn khung giờ đến nhận món'}
              {step === 3 &&
                (isFreeRescue
                  ? 'Xác nhận nhận suất 0đ cộng đồng'
                  : 'Xác nhận đặt giữ & nhận món tại quầy')}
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
        <div className="grid grid-cols-3 gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs">
          {[
            { num: 1, label: '1. Số lượng' },
            { num: 2, label: '2. Khung giờ' },
            { num: 3, label: isFreeRescue ? '3. Xác nhận 0đ' : '3. Xác nhận' },
          ].map((s) => {
            const isCurrent = step === s.num;
            const isCompletedStep = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                disabled={!isCompletedStep}
                onClick={() => isCompletedStep && setStep(s.num)}
                className={`inline-flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-center font-bold transition ${
                  isCurrent
                    ? isFreeRescue
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-eco-700 text-white shadow-sm'
                    : isCompletedStep
                      ? 'border border-eco-200 bg-eco-50/70 text-eco-700 hover:bg-eco-100'
                      : 'cursor-default border border-slate-200 bg-white text-slate-400'
                }`}
              >
                {isCompletedStep && <Check className="h-3.5 w-3.5 shrink-0" />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {/* Account Restriction Cards */}
          {isLocked && (
            <div className="rounded-2xl border border-crimson-200 bg-crimson-50 p-4 text-xs text-crimson-900">
              <div className="flex items-start gap-3">
                <Lock className="mt-0.5 h-5 w-5 shrink-0 text-crimson-600" />
                <div className="flex-1">
                  <p className="text-sm font-extrabold text-crimson-800">
                    Tài khoản đang tạm hạn chế đặt giữ
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Tài khoản của bạn đã ghi nhận{' '}
                    <strong>{user.active_violations_30d}/3 lần</strong> hủy sát giờ hoặc không đến
                    nhận trong 30 ngày qua. Quyền đặt giữ sẽ tự mở lại vào{' '}
                    <strong>{formatDateTimeVN(user.penalty_until)}</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={handleGoToOrders}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-crimson-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-crimson-700"
                  >
                    <span>Xem đơn hàng của tôi</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {!isLocked && reachedMaxPending && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-urgent-600" />
                <div className="flex-1">
                  <p className="text-sm font-extrabold text-amber-900">
                    Bạn đang giữ tối đa 2/2 đơn chờ nhận
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Để mọi người cùng có cơ hội giải cứu thực phẩm, mỗi tài khoản chỉ giữ tối đa 2
                    đơn chờ nhận cùng lúc. Hãy đến nhận món hoặc hủy bớt đơn cũ trước khi đặt thêm.
                  </p>
                  <button
                    type="button"
                    onClick={handleGoToOrders}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-urgent-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-urgent-700"
                  >
                    <span>Đi tới Đơn hàng của tôi</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Out of Stock, Expired, or Inactive Product Banner */}
          {(isOutOfStock || isExpired || isInactive) && (
            <div className="rounded-2xl border border-crimson-200 bg-crimson-50 p-3.5 text-xs text-crimson-900">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-crimson-600" />
                <div className="flex-1">
                  <p className="text-sm font-extrabold text-crimson-800">
                    {isExpired
                      ? 'Món ăn đã hết hạn sử dụng'
                      : isInactive
                        ? 'Món ăn hiện tạm ngưng phục vụ'
                        : 'Món ăn đã hết suất khả dụng'}
                  </p>
                  <p className="mt-1 leading-relaxed">
                    {isExpired
                      ? 'Lô thực phẩm này vừa chạm mốc hết hạn sử dụng nên không thể đặt giữ thêm để đảm bảo an toàn thực phẩm.'
                      : isInactive
                        ? 'Lô thực phẩm này hiện không còn ở trạng thái mở bán. Vui lòng chọn món khác trên bản đồ Quy Nhơn.'
                        : 'Tất cả suất ăn của món này vừa được khách hàng khác đặt giữ hết. Hãy thử làm mới hoặc chọn món khác gần bạn.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Inline Server Error Box with Refresh Action */}
          {inlineError && (
            <div className="rounded-2xl border border-crimson-200 bg-crimson-50 p-4 text-xs text-crimson-900">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-crimson-600" />
                <div className="flex-1">
                  <p className="font-extrabold text-crimson-800">{inlineError.friendlyTitle}</p>
                  <p className="mt-1 leading-relaxed">{inlineError.detail}</p>
                  {inlineError.actionHint && (
                    <p className="mt-1 text-[11px] font-medium text-crimson-700">
                      {inlineError.actionHint}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={refreshingDetail}
                      onClick={() => fetchFreshProduct({ silent: false })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-crimson-200 px-3 py-1.5 text-xs font-bold text-crimson-800 transition hover:bg-crimson-100 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${refreshingDetail ? 'animate-spin' : ''}`}
                      />
                      <span>Làm mới tình trạng món</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Product Mini Summary Card */}
          <div
            className={`flex gap-4 rounded-2xl border p-3.5 ${
              isFreeRescue ? 'border-teal-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <img
              src={getProductImage(detail)}
              alt={detail.name}
              onError={handleFoodImageError}
              className="h-20 w-20 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                <Store className="h-3.5 w-3.5 text-eco-600" />
                <span className="truncate">{detail.store_name}</span>
                {Number(detail.reviews?.review_count) > 0 &&
                  detail.reviews?.avg_rating !== null &&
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
                {isFreeRescue ? (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2 py-0.5 text-xs font-black text-white">
                    <Gift className="h-3 w-3" />
                    0đ — Miễn phí cộng đồng
                  </span>
                ) : (
                  <span className="text-sm font-black text-eco-700">
                    {formatCurrency(effectivePrice)}
                  </span>
                )}
                {!isFreeRescue && extraMarkdownPercent > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-urgent-100 px-2 py-0.5 text-[10px] font-bold text-urgent-700">
                    <Sparkles className="h-2.5 w-2.5" />
                    Đã giảm thêm {extraMarkdownPercent}%
                  </span>
                )}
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
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      Số lượng muốn đặt giữ
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Hiện còn:{' '}
                      <strong className={isOutOfStock ? 'text-crimson-600' : 'text-eco-700'}>
                        {detail.available_stock} suất
                      </strong>{' '}
                      · Tối đa {perOrderLimit} suất/đơn
                      {isFreeRescue ? ' (chia sẻ cộng đồng)' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label="Giảm số lượng"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={quantity <= 1 || isBlocked}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100 disabled:opacity-40"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-8 text-center text-lg font-black tabular-nums text-slate-900">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      aria-label="Tăng số lượng"
                      onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                      disabled={quantity >= maxQty || isBlocked}
                      className={`flex h-10 w-10 items-center justify-center rounded-xl border text-white transition disabled:opacity-40 ${
                        isFreeRescue
                          ? 'border-teal-600 bg-teal-600 hover:bg-teal-700'
                          : 'border-eco-600 bg-eco-600 hover:bg-eco-700'
                      }`}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="font-bold text-slate-700">Hướng dẫn bảo quản</div>
                  <p className="mt-1 text-slate-600">
                    {detail.storage_condition || 'Bảo quản theo hướng dẫn tại cửa hàng'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="font-bold text-slate-700">Lưu ý thành phần dễ dị ứng</div>
                  <p className="mt-1 text-slate-600">
                    {detail.allergen_info || 'Không có cảnh báo dị ứng đặc biệt'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-eco-50 px-4 py-3 text-xs text-eco-900">
                <span className="font-semibold">Tác động môi trường cho đơn này:</span>
                <span className="font-extrabold">
                  Cứu {formatWeightKg(savedKg)} · Giảm {(savedKg * 2.5).toFixed(2)} kg CO₂e
                </span>
              </div>

              {Array.isArray(detail.reviews?.recent) && detail.reviews.recent.length > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      <span>
                        Nhận xét gần đây về cửa hàng (
                        {detail.reviews.review_count || detail.reviews.recent.length})
                      </span>
                    </div>
                    {detail.reviews.avg_rating !== null &&
                      detail.reviews.avg_rating !== undefined && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-800">
                          {Number(detail.reviews.avg_rating).toFixed(1)} / 5.0
                        </span>
                      )}
                  </div>
                  <div className="max-h-36 space-y-2 overflow-y-auto pr-1">
                    {detail.reviews.recent.slice(0, 3).map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">{rev.customer_name}</span>
                          <div className="flex items-center gap-1">
                            <span className="inline-flex items-center gap-0.5 font-extrabold text-amber-600">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                              {rev.rating}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              · {formatDateTimeVN(rev.created_at)}
                            </span>
                          </div>
                        </div>
                        {rev.comment && (
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                            &ldquo;{rev.comment}&rdquo;
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Pickup Slot Selection */}
          {step === 2 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-bold text-slate-800">
                  Chọn khung giờ đến quầy nhận món hôm nay:
                </span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                  Ngưng nhận trước giờ đóng cửa {detail.cut_off_minutes || 45} phút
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
                    Hiện chưa có khung giờ nhận hàng khả dụng cho món ăn này.
                  </p>
                  <p className="mt-1 text-amber-800">
                    Các khung giờ hôm nay có thể đã kín chỗ hoặc quá gần hạn sử dụng món ăn.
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
                        disabled={isFull || isBlocked}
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
                              {(() => {
                                const endMs = parseDateMs(slot.slot_end);
                                return Number.isFinite(endMs)
                                  ? formatTimeHM(new Date(endMs - 30 * 60000))
                                  : '--:--';
                              })()}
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
                          {isFull
                            ? 'Đã kín chỗ'
                            : `Còn ${remainingCapacity}/${slot.max_orders} lượt`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: Confirmation */}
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
                    <span className="flex items-center gap-1 text-right font-medium text-slate-700">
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
                  <span className="text-slate-500">Đơn đang giữ của bạn</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-extrabold ${
                      reachedMaxPending
                        ? 'bg-crimson-100 text-crimson-700'
                        : 'bg-eco-100 text-eco-800'
                    }`}
                  >
                    {activePending}/2 đơn chờ nhận
                  </span>
                </div>
                <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-800">
                    {isFreeRescue ? 'Chi phí tại quầy' : 'Tổng tiền thanh toán tại quầy'}
                  </span>
                  {isFreeRescue ? (
                    <span className="inline-flex items-center gap-1.5 text-base font-black text-teal-700">
                      <HeartHandshake className="h-4 w-4" />
                      0đ — Miễn phí cộng đồng
                    </span>
                  ) : (
                    <span className="text-lg font-black text-eco-700">
                      {formatCurrency(totalAmount)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-urgent-600" />
                <div className="leading-relaxed">
                  <strong>Cam kết đến nhận đúng hẹn:</strong> Sau khi xác nhận, suất ăn sẽ được giữ
                  riêng cho bạn. Nếu có việc bận, hãy hủy trước giờ kết thúc khung nhận ít nhất 30
                  phút để cửa hàng kịp chia sẻ lại cho người khác. Việc hủy sát giờ hoặc không đến
                  nhận 3 lần trong 30 ngày sẽ tạm hạn chế quyền đặt giữ trong 7 ngày.
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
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
              disabled={isBlocked || (step === 2 && !selectedSlot)}
              onClick={() => setStep((s) => s + 1)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isFreeRescue ? 'bg-teal-600 hover:bg-teal-700' : 'bg-eco-700 hover:bg-eco-800'
              }`}
            >
              <span>Tiếp tục</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !selectedSlot || isBlocked}
              onClick={handleConfirmReserve}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold text-white shadow-md transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isFreeRescue
                  ? 'bg-teal-600 shadow-teal-600/20 hover:bg-teal-700'
                  : 'bg-eco-700 shadow-eco-700/20 hover:bg-eco-800'
              }`}
            >
              {isFreeRescue ? <Gift className="h-4 w-4" /> : <Package className="h-4 w-4" />}
              <span>
                {submitting
                  ? 'Đang giữ suất...'
                  : isFreeRescue
                    ? `Xác nhận nhận ${quantity} suất 0đ`
                    : `Xác nhận đặt giữ (${formatCurrency(totalAmount)})`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
