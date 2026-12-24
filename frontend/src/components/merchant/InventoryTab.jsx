import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Edit3,
  Gift,
  HeartHandshake,
  Plus,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  X,
} from 'lucide-react';
import { merchantApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatDateTimeVN,
  getServerNowMs,
  toLocalDateTimeInputValue,
} from '../../utils/format';

const PRODUCT_STATUS_META = {
  ACTIVE: {
    label: 'Đang mở bán',
    badgeClass: 'bg-eco-50 text-eco-800 border-eco-200',
  },
  SOLD_OUT: {
    label: 'Đã hết suất',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  RECALLED: {
    label: 'Đã thu hồi ATVSTP',
    badgeClass: 'bg-crimson-50 text-crimson-700 border-crimson-200',
  },
  EXPIRED: {
    label: 'Đã hết hạn',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  HIDDEN: {
    label: 'Đang tạm ẩn',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

function ProductFormModal({ product, categories, onClose, onSaved }) {
  const isEdit = Boolean(product);
  const toast = useToast();

  const initialDiscount =
    product?.discount_price !== undefined && product?.discount_price !== null
      ? Number(product.discount_price)
      : 22000;
  const initialIsFree = Boolean(product && Number(product.discount_price) === 0);

  const [initialExpiryInput] = useState(() =>
    product?.expiry_time
      ? toLocalDateTimeInputValue(new Date(product.expiry_time))
      : toLocalDateTimeInputValue(new Date(Date.now() + 4 * 3600 * 1000))
  );
  const [isFreeNow, setIsFreeNow] = useState(initialIsFree);
  const [prevAllowFreeRescue, setPrevAllowFreeRescue] = useState(
    initialIsFree ? false : Boolean(product?.allow_free_rescue)
  );
  const [lastPaidPrice, setLastPaidPrice] = useState(
    initialDiscount > 0
      ? initialDiscount
      : Math.max(10000, Math.round((product?.original_price || 50000) / 2))
  );

  const [form, setForm] = useState({
    category_id: product?.category_id || categories[0]?.id || 1,
    name: product?.name || '',
    original_price: product?.original_price ?? 50000,
    discount_price: initialDiscount,
    unit_weight_kg: product?.unit_weight_kg ?? 0.35,
    allergen_info: product?.allergen_info || '',
    storage_condition: product?.storage_condition || 'Ngăn mát tủ lạnh 2-8°C',
    expiry_time: initialExpiryInput,
    initial_stock: product?.initial_stock ?? 10,
    add_stock: 0,
    auto_markdown_enabled:
      product?.auto_markdown_enabled !== undefined && product?.auto_markdown_enabled !== null
        ? Boolean(product.auto_markdown_enabled)
        : true,
    allow_free_rescue: Boolean(product?.allow_free_rescue) || initialIsFree,
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleToggleFreeNow = (checked) => {
    setIsFreeNow(checked);
    if (checked) {
      const currentNum = Number(form.discount_price);
      if (form.discount_price !== '' && Number.isFinite(currentNum) && currentNum > 0) {
        setLastPaidPrice(currentNum);
      }
      setPrevAllowFreeRescue(Boolean(form.allow_free_rescue));
      setForm((prev) => ({
        ...prev,
        discount_price: 0,
        allow_free_rescue: true,
      }));
    } else {
      const orig = Number(form.original_price) || 50000;
      const restored =
        lastPaidPrice > 0 && lastPaidPrice < orig
          ? lastPaidPrice
          : Math.max(1000, Math.floor((orig * 0.5) / 1000) * 1000);
      setForm((prev) => ({
        ...prev,
        discount_price: restored,
        allow_free_rescue: prevAllowFreeRescue,
      }));
    }
  };

  const handleDiscountPriceChange = (val) => {
    const num = Number(val);
    if (val !== '' && Number.isFinite(num) && num > 0) {
      setLastPaidPrice(num);
    }
    setForm((prev) => ({
      ...prev,
      discount_price: val,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = form.name.trim();
    const trimmedStorage = form.storage_condition.trim();
    const origPrice = Number(form.original_price);
    const discPrice = isFreeNow
      ? 0
      : form.discount_price === '' || form.discount_price === null
        ? NaN
        : Number(form.discount_price);

    if (trimmedName.length < 2) {
      toast.warning('Tên sản phẩm không được để trống (tối thiểu 2 ký tự).');
      return;
    }
    if (!trimmedStorage) {
      toast.warning('Vui lòng nhập điều kiện bảo quản thực phẩm.');
      return;
    }
    if (!Number.isFinite(origPrice) || origPrice <= 0) {
      toast.warning('Giá gốc phải lớn hơn 0đ.');
      return;
    }
    if (!Number.isFinite(discPrice) || discPrice < 0) {
      toast.warning('Vui lòng nhập giá giải cứu hợp lệ (từ 0đ trở lên).');
      return;
    }
    if (discPrice >= origPrice) {
      toast.warning('Giá giải cứu phải thấp hơn giá gốc.');
      return;
    }

    const expiryMs = new Date(form.expiry_time).getTime();
    if (!Number.isFinite(expiryMs)) {
      toast.warning('Vui lòng chọn thời điểm hạn sử dụng hợp lệ.');
      return;
    }
    if (!isEdit && expiryMs < getServerNowMs() + 90 * 60 * 1000) {
      toast.warning(
        'Hạn sử dụng của lô thực phẩm mới phải cách thời điểm hiện tại tối thiểu 90 phút.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const allowFreeFlag = Boolean(isFreeNow || form.allow_free_rescue);
      if (isEdit) {
        const payload = {
          category_id: Number(form.category_id),
          name: trimmedName,
          original_price: origPrice,
          discount_price: discPrice,
          unit_weight_kg: Number(form.unit_weight_kg),
          allergen_info: form.allergen_info.trim() || null,
          storage_condition: trimmedStorage,
          auto_markdown_enabled: Boolean(form.auto_markdown_enabled),
          allow_free_rescue: allowFreeFlag,
        };
        if (form.expiry_time !== initialExpiryInput) {
          payload.expiry_time = new Date(form.expiry_time).toISOString();
        }
        if (Number(form.add_stock) > 0) {
          payload.add_stock = Number(form.add_stock);
        }
        await merchantApi.updateProduct(product.id, payload);
        toast.success('Đã cập nhật thông tin lô thực phẩm thành công!');
      } else {
        await merchantApi.createProduct({
          category_id: Number(form.category_id),
          name: trimmedName,
          original_price: origPrice,
          discount_price: discPrice,
          unit_weight_kg: Number(form.unit_weight_kg),
          allergen_info: form.allergen_info.trim() || null,
          storage_condition: trimmedStorage,
          expiry_time: new Date(form.expiry_time).toISOString(),
          initial_stock: Number(form.initial_stock),
          auto_markdown_enabled: Boolean(form.auto_markdown_enabled),
          allow_free_rescue: allowFreeFlag,
        });
        toast.success(
          discPrice === 0
            ? 'Đã mở lô Giải cứu 0đ Cộng đồng thành công!'
            : 'Đã đăng bán lô thực phẩm cận hạn mới thành công!'
        );
      }
      onSaved();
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
      aria-labelledby="product-form-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-eco-700 px-6 py-4 text-white">
          <h3 id="product-form-modal-title" className="text-base font-extrabold">
            {isEdit ? `Chỉnh sửa: ${product.name}` : 'Đăng bán lô thực phẩm cận hạn mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Tên sản phẩm</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="VD: Bánh Croissant Bơ Pháp Nướng Trong Ngày"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Danh mục</label>
              <select
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-eco-600 focus:outline-none"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Khối lượng / suất (kg)
              </label>
              <input
                type="number"
                step="0.05"
                min="0.05"
                required
                value={form.unit_weight_kg}
                onChange={(e) => setForm({ ...form, unit_weight_kg: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Quick Toggle: Open 0đ Community Food Rescue Immediately */}
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 transition hover:bg-emerald-50">
            <input
              type="checkbox"
              checked={isFreeNow}
              onChange={(e) => handleToggleFreeNow(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
            />
            <div className="text-xs">
              <div className="flex items-center gap-1.5 font-extrabold text-emerald-900">
                <Gift className="h-3.5 w-3.5 text-emerald-600" />
                <span>Mở Giải cứu 0đ Cộng đồng ngay</span>
              </div>
              <p className="mt-0.5 text-[11px] text-emerald-800/80">
                Đặt giá bán về 0đ để chia sẻ miễn phí cho người dân, sinh viên và cộng đồng địa
                phương thay vì bỏ phí cuối ngày.
              </p>
            </div>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Giá gốc (VNĐ)</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={form.original_price}
                onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Giá giải cứu (VNĐ · 0đ = Miễn phí)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                disabled={isFreeNow}
                value={form.discount_price}
                onChange={(e) => handleDiscountPriceChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none disabled:bg-emerald-50 disabled:font-extrabold disabled:text-emerald-700"
              />
            </div>
          </div>

          {/* Dynamic Rescue Controls */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Chế độ giải cứu thông minh cận giờ
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white p-3 border border-slate-200/80">
              <input
                type="checkbox"
                checked={form.auto_markdown_enabled}
                onChange={(e) => setForm({ ...form, auto_markdown_enabled: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-eco-700 focus:ring-eco-600"
              />
              <div className="text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <TrendingDown className="h-3.5 w-3.5 text-urgent-600" />
                  <span>Bật Giảm giá động cận giờ</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed">
                  Tự động giảm thêm 20% khi còn dưới 3 giờ và giảm thêm 40% khi còn dưới 90 phút so
                  với giá giải cứu.
                </p>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white p-3 border border-slate-200/80">
              <input
                type="checkbox"
                checked={form.allow_free_rescue}
                disabled={isFreeNow}
                onChange={(e) => setForm({ ...form, allow_free_rescue: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <div className="text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <HeartHandshake className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Tự động chuyển Giải cứu 0đ ở giờ chót</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed">
                  Tự động chia sẻ miễn phí 0đ khi còn dưới 90 phút trước hạn sử dụng thay vì tiêu
                  hủy.
                </p>
              </div>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Hạn sử dụng (tối thiểu sau hiện tại 90 phút)
              </label>
              <input
                type="datetime-local"
                required
                value={form.expiry_time}
                onChange={(e) => setForm({ ...form, expiry_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>

            {isEdit ? (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Bổ sung thêm số lượng bán
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.add_stock}
                  onChange={(e) => setForm({ ...form, add_stock: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Tổng số lượng mở bán
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={form.initial_stock}
                  onChange={(e) => setForm({ ...form, initial_stock: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Điều kiện bảo quản
              </label>
              <input
                type="text"
                required
                value={form.storage_condition}
                onChange={(e) => setForm({ ...form, storage_condition: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Cảnh báo dị ứng thực phẩm
              </label>
              <input
                type="text"
                value={form.allergen_info}
                onChange={(e) => setForm({ ...form, allergen_info: e.target.value })}
                placeholder="Bột mì, sữa, trứng..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-eco-700 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
            >
              {submitting
                ? 'Đang lưu...'
                : isEdit
                  ? 'Lưu thay đổi'
                  : isFreeNow
                    ? 'Mở Giải cứu 0đ ngay'
                    : 'Đăng bán ngay'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ConvertFreeConfirmModal({ product, onClose, onConverted }) {
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await merchantApi.convertProductToFree(product.id);
      toast.success(
        `Đã chuyển "${product.name}" (${product.available_stock} suất còn lại) sang Giải cứu 0đ Cộng đồng!`,
        'Chia sẻ 0đ thành công'
      );
      onConverted();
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
      aria-labelledby="convert-free-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-emerald-600 px-6 py-4 text-white">
          <div className="flex items-center gap-2">
            <Gift className="h-5 w-5" />
            <h3 id="convert-free-modal-title" className="text-base font-extrabold">
              Chuyển sang Giải cứu 0đ Cộng đồng
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-1.5">
            <p className="font-extrabold text-emerald-800">Sản phẩm: {product.name}</p>
            <p className="leading-relaxed">
              Toàn bộ <strong>{product.available_stock} suất đang mở bán</strong> sẽ được chuyển
              ngay về giá <strong>Miễn phí 0đ</strong> để cộng đồng địa phương có thể đặt giữ và đến
              nhận trước giờ hết hạn, giảm tối đa rác thải thực phẩm.
            </p>
            <p className="text-[11px] text-emerald-700">
              Lưu ý: Các đơn hàng khách đã đặt giữ trước đó vẫn giữ nguyên giá tại thời điểm đặt.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Để sau
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{submitting ? 'Đang chuyển đổi...' : 'Xác nhận chuyển 0đ ngay'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function RecallConfirmModal({ product, onClose, onRecalled }) {
  const toast = useToast();
  const [reason, setReason] = useState(
    'Phát hiện bất thường nhiệt độ tủ bảo quản — thu hồi phòng ngừa ATVSTP'
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleRecall = async (e) => {
    e.preventDefault();
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      toast.warning('Vui lòng nhập rõ lý do thu hồi an toàn thực phẩm.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await merchantApi.recallProduct(product.id, trimmedReason);
      toast.warning(
        `Đã thu hồi khẩn cấp "${product.name}" và hủy an toàn ${
          res?.affected_orders_count ?? 0
        } đơn đang chờ lấy (không tính điểm phạt cho khách hàng).`,
        'Thu hồi khẩn cấp ATVSTP'
      );
      onRecalled();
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
      aria-labelledby="recall-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-crimson-600 px-6 py-4 text-white">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" />
            <h3 id="recall-modal-title" className="text-base font-extrabold">
              Thu hồi khẩn cấp ATVSTP
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleRecall} className="p-6 space-y-4">
          <div className="rounded-2xl border border-crimson-200 bg-crimson-50 p-4 text-xs text-crimson-900 space-y-1.5">
            <p className="font-extrabold text-crimson-700">Sản phẩm: {product.name}</p>
            <p className="leading-relaxed">
              Thao tác này sẽ lập tức ngừng bán toàn bộ tồn kho đang mở bán (
              {product.available_stock} suất) và đang giữ ({product.reserved_stock} suất), đồng thời
              tự động hủy an toàn mọi đơn đang chờ lấy mà <strong>không tính điểm phạt</strong> cho
              khách hàng.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Lý do thu hồi an toàn thực phẩm
            </label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-800 focus:border-crimson-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-crimson-600 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-crimson-700 disabled:opacity-50"
            >
              {submitting ? 'Đang thu hồi...' : 'Xác nhận Thu hồi khẩn cấp'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function InventoryTab({ products = [], categories = [], onChanged }) {
  const [editingProduct, setEditingProduct] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [recallingProduct, setRecallingProduct] = useState(null);
  const [convertingFreeProduct, setConvertingFreeProduct] = useState(null);

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            Quản lý Kho Thực phẩm, Giảm giá động & Giải cứu 0đ
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Theo dõi trực tiếp số suất đang mở bán, đang giữ, đã giải cứu và chuyển nhanh sang chia
            sẻ 0đ cuối ngày.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800"
        >
          <Plus className="h-4 w-4" />
          <span>Đăng món cận hạn mới</span>
        </button>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-eco-500" /> Đang mở bán
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Khách đang giữ
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Đã bàn giao
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-crimson-500" /> Hết hạn / Thu hồi
        </span>
      </div>

      {/* Products Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              <th className="px-3 py-3">Sản phẩm & Giá hiện tại</th>
              <th className="px-3 py-3">Trạng thái & Hạn dùng</th>
              <th className="px-3 py-3">Phân bổ tồn kho</th>
              <th className="px-3 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {products.map((p) => {
              const total = Math.max(1, Number(p.initial_stock || 0));
              const pctAvail = (Number(p.available_stock) / total) * 100;
              const pctRes = (Number(p.reserved_stock) / total) * 100;
              const pctSold = (Number(p.sold_stock) / total) * 100;
              const pctExp = (Number(p.expired_unsold_stock) / total) * 100;
              const isRecalled = p.status === 'RECALLED';
              const isExpiredStatus = p.status === 'EXPIRED';
              const isTerminalProduct = isRecalled || isExpiredStatus;
              const displayStatus = p.display_status || p.status;

              const baseDiscountPrice = Number(p.discount_price ?? 0);
              const effectivePrice =
                p.effective_price !== undefined && p.effective_price !== null
                  ? Number(p.effective_price)
                  : baseDiscountPrice;
              const isFreeNow =
                Boolean(p.is_free_rescue) ||
                effectivePrice === 0 ||
                p.rescue_tier === 'FREE_RESCUE';
              const isDynamicMarkdown = !isFreeNow && effectivePrice < baseDiscountPrice;
              const extraMarkdownPct = Number(p.extra_markdown_percent || 0);

              const canConvertToFree =
                p.status === 'ACTIVE' && Number(p.available_stock) > 0 && !isFreeNow;

              const statusMeta = PRODUCT_STATUS_META[displayStatus] || {
                label: displayStatus,
                badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
              };

              return (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3.5 align-top">
                    <div className="font-extrabold text-slate-900">{p.name}</div>

                    {/* Live Effective Price vs Base Discount & Original */}
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {isFreeNow ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-black text-emerald-700">
                          <Gift className="h-3 w-3" />
                          Miễn phí 0đ
                        </span>
                      ) : isDynamicMarkdown ? (
                        <>
                          <span className="font-black text-urgent-600">
                            {formatCurrency(effectivePrice)}
                          </span>
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-urgent-50 border border-urgent-200 px-1.5 py-0.5 text-[10px] font-extrabold text-urgent-700">
                            <TrendingDown className="h-2.5 w-2.5" />
                            {extraMarkdownPct > 0
                              ? `Giảm thêm ${extraMarkdownPct}%`
                              : 'Giảm cận giờ'}
                          </span>
                          <span className="text-[11px] text-slate-400 line-through">
                            {formatCurrency(baseDiscountPrice)}
                          </span>
                        </>
                      ) : (
                        <span className="font-bold text-eco-700">
                          {formatCurrency(effectivePrice)}
                        </span>
                      )}

                      <span className="text-slate-400 line-through">
                        {formatCurrency(p.original_price)}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {p.category_name} · {Number(p.unit_weight_kg).toFixed(2)}kg
                      </span>
                    </div>

                    {/* Active Dynamic / Auto-Free Policy Indicators */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      {p.auto_markdown_enabled !== false && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                          <Clock className="h-2.5 w-2.5" />
                          Giảm giá động cận giờ
                        </span>
                      )}
                      {p.allow_free_rescue && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                          <HeartHandshake className="h-2.5 w-2.5" />
                          Tự động 0đ giờ chót
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 py-3.5 align-top">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${statusMeta.badgeClass}`}
                    >
                      {statusMeta.label}
                    </span>
                    <div className="mt-1.5 text-[11px] font-medium text-slate-600">
                      HSD: {formatDateTimeVN(p.expiry_time)}
                    </div>
                  </td>

                  <td className="px-3 py-3.5 align-top min-w-[270px]">
                    {/* Stacked 4-State Stock Bar */}
                    <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      {pctAvail > 0 && (
                        <div style={{ width: `${pctAvail}%` }} className="bg-eco-500" />
                      )}
                      {pctRes > 0 && (
                        <div style={{ width: `${pctRes}%` }} className="bg-amber-400" />
                      )}
                      {pctSold > 0 && (
                        <div style={{ width: `${pctSold}%` }} className="bg-sky-500" />
                      )}
                      {pctExp > 0 && (
                        <div style={{ width: `${pctExp}%` }} className="bg-crimson-500" />
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span className="font-bold text-eco-700">Mở bán: {p.available_stock}</span>
                      <span className="font-bold text-amber-700">Đang giữ: {p.reserved_stock}</span>
                      <span className="font-bold text-sky-700">Đã giao: {p.sold_stock}</span>
                      <span className="font-bold text-crimson-700">
                        Hết hạn: {p.expired_unsold_stock}
                      </span>
                      <span className="font-extrabold text-slate-800">Tổng: {p.initial_stock}</span>
                    </div>
                  </td>

                  <td className="px-3 py-3.5 align-top text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {!isTerminalProduct && (
                        <>
                          {canConvertToFree && (
                            <button
                              type="button"
                              onClick={() => setConvertingFreeProduct(p)}
                              className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-800 shadow-sm transition hover:bg-emerald-600 hover:text-white"
                            >
                              <Gift className="h-3.5 w-3.5" />
                              <span>Chuyển 0đ Cộng đồng</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setEditingProduct(p)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Sửa</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setRecallingProduct(p)}
                            className="inline-flex items-center gap-1 rounded-xl bg-crimson-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white shadow-sm hover:bg-crimson-700"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Thu hồi khẩn cấp ATVSTP</span>
                          </button>
                        </>
                      )}
                      {isRecalled && (
                        <span className="text-[11px] font-bold text-crimson-600">
                          Đã thu hồi ATVSTP
                        </span>
                      )}
                      {isExpiredStatus && (
                        <span className="text-[11px] font-semibold text-slate-500">Đã hết hạn</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {products.length === 0 && (
              <tr>
                <td colSpan={4} className="py-10 text-center text-slate-500">
                  Cửa hàng chưa có sản phẩm nào. Hãy bấm &ldquo;Đăng món cận hạn mới&rdquo;.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showCreate && (
        <ProductFormModal
          categories={categories}
          onClose={() => setShowCreate(false)}
          onSaved={() => {
            setShowCreate(false);
            onChanged();
          }}
        />
      )}

      {editingProduct && (
        <ProductFormModal
          product={editingProduct}
          categories={categories}
          onClose={() => setEditingProduct(null)}
          onSaved={() => {
            setEditingProduct(null);
            onChanged();
          }}
        />
      )}

      {convertingFreeProduct && (
        <ConvertFreeConfirmModal
          product={convertingFreeProduct}
          onClose={() => setConvertingFreeProduct(null)}
          onConverted={() => {
            setConvertingFreeProduct(null);
            onChanged();
          }}
        />
      )}

      {recallingProduct && (
        <RecallConfirmModal
          product={recallingProduct}
          onClose={() => setRecallingProduct(null)}
          onRecalled={() => {
            setRecallingProduct(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}
