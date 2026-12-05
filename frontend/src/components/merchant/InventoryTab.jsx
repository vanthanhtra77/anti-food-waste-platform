import { useState } from 'react';
import { AlertTriangle, Edit3, Plus, ShieldAlert, X } from 'lucide-react';
import { merchantApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDateTimeVN, toLocalDateTimeInputValue } from '../../utils/format';

function ProductFormModal({ product, categories, onClose, onSaved }) {
  const isEdit = Boolean(product);
  const toast = useToast();

  const defaultExpiry = new Date(Date.now() + 4 * 3600 * 1000);

  const [form, setForm] = useState({
    category_id: product?.category_id || categories[0]?.id || 1,
    name: product?.name || '',
    original_price: product?.original_price || 50000,
    discount_price: product?.discount_price || 22000,
    unit_weight_kg: product?.unit_weight_kg || 0.35,
    allergen_info: product?.allergen_info || '',
    storage_condition: product?.storage_condition || 'Ngăn mát tủ lạnh 2-8°C',
    expiry_time: product?.expiry_time
      ? toLocalDateTimeInputValue(new Date(product.expiry_time))
      : toLocalDateTimeInputValue(defaultExpiry),
    initial_stock: product?.initial_stock || 10,
    add_stock: 0,
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const expiryIso = new Date(form.expiry_time).toISOString();
      if (isEdit) {
        const payload = {
          category_id: Number(form.category_id),
          name: form.name.trim(),
          original_price: Number(form.original_price),
          discount_price: Number(form.discount_price),
          unit_weight_kg: Number(form.unit_weight_kg),
          allergen_info: form.allergen_info.trim() || null,
          storage_condition: form.storage_condition.trim(),
          expiry_time: expiryIso,
        };
        if (Number(form.add_stock) > 0) {
          payload.add_stock = Number(form.add_stock);
        }
        await merchantApi.updateProduct(product.id, payload);
        toast.success('Đã cập nhật thông tin lô thực phẩm!');
      } else {
        await merchantApi.createProduct({
          category_id: Number(form.category_id),
          name: form.name.trim(),
          original_price: Number(form.original_price),
          discount_price: Number(form.discount_price),
          unit_weight_kg: Number(form.unit_weight_kg),
          allergen_info: form.allergen_info.trim() || null,
          storage_condition: form.storage_condition.trim(),
          expiry_time: expiryIso,
          initial_stock: Number(form.initial_stock),
        });
        toast.success('Đã đăng bán lô thực phẩm cận hạn mới (BR-03/BR-04 hợp lệ)!');
      }
      onSaved();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-eco-700 px-6 py-4 text-white">
          <h3 className="text-base font-extrabold">
            {isEdit ? `Chỉnh sửa: ${product.name}` : 'Đăng bán lô thực phẩm cận hạn mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Giá gốc (VNĐ)</label>
              <input
                type="number"
                min="1000"
                step="1000"
                required
                value={form.original_price}
                onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Giá giải cứu (VNĐ &lt; Giá gốc)
              </label>
              <input
                type="number"
                min="1000"
                step="1000"
                required
                value={form.discount_price}
                onChange={(e) => setForm({ ...form, discount_price: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Hạn sử dụng (≥ NOW + 90 phút · BR-02)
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
                  Bổ sung thêm tồn kho (Add Stock)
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
                  Tổng số lượng mở bán (Initial Stock)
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
                Thông tin dị ứng (Allergens)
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
              {submitting ? 'Đang lưu...' : isEdit ? 'Lưu thay đổi' : 'Đăng bán ngay'}
            </button>
          </div>
        </form>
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

  const handleRecall = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await merchantApi.recallProduct(product.id, reason.trim());
      toast.warning(
        `Đã thu hồi khẩn cấp "${product.name}". Hủy an toàn ${
          res?.affected_orders_count ?? 0
        } đơn PENDING (0 lỗi phạt cho khách hàng).`,
        'Thu hồi ATVSTP (BR-04)'
      );
      onRecalled();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-crimson-600 px-6 py-4 text-white">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" />
            <h3 className="text-base font-extrabold">Thu hồi khẩn cấp ATVSTP (BR-04)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleRecall} className="p-6 space-y-4">
          <div className="rounded-2xl border border-crimson-200 bg-crimson-50 p-4 text-xs text-crimson-900 space-y-1.5">
            <p className="font-extrabold text-crimson-700">Sản phẩm: {product.name}</p>
            <p className="leading-relaxed">
              Thao tác này sẽ lập tức chuyển toàn bộ tồn kho khả dụng ({product.available_stock}) và
              đang giữ ({product.reserved_stock}) sang <code>expired_unsold_stock</code>, hủy tất cả
              đơn <strong>PENDING</strong> sang <code>CANCELLED_BY_SAFETY</code> với{' '}
              <strong>0 điểm phạt</strong> cho khách hàng.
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

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            Quản lý Tồn kho 4 Trạng thái & Thu hồi ATVSTP (BR-03, BR-04)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Phương trình bảo toàn bất biến:{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-eco-800">
              initial = available + reserved + sold + expired_unsold
            </code>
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
          <span className="h-2.5 w-2.5 rounded-full bg-eco-500" /> Available (Khả dụng)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Reserved (Đang giữ)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Sold (Đã bán COD)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-crimson-500" /> Expired / Recalled
        </span>
      </div>

      {/* Products Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              <th className="px-3 py-3">Sản phẩm & Giá</th>
              <th className="px-3 py-3">Trạng thái & HSD</th>
              <th className="px-3 py-3">Bảo toàn 4 Trạng thái (BR-03)</th>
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

              const statusBadge =
                {
                  ACTIVE: 'bg-eco-50 text-eco-800 border-eco-200',
                  RECALLED: 'bg-crimson-50 text-crimson-700 border-crimson-200',
                  EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
                  HIDDEN: 'bg-amber-50 text-amber-800 border-amber-200',
                }[p.status] || 'bg-slate-100 text-slate-700 border-slate-200';

              return (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3.5 align-top">
                    <div className="font-extrabold text-slate-900">{p.name}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="font-bold text-eco-700">
                        {formatCurrency(p.discount_price)}
                      </span>
                      <span className="text-slate-400 line-through">
                        {formatCurrency(p.original_price)}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {p.category_name} · {Number(p.unit_weight_kg).toFixed(2)}kg
                      </span>
                    </div>
                  </td>

                  <td className="px-3 py-3.5 align-top">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${statusBadge}`}
                    >
                      {p.status}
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
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
                      <span className="font-bold text-eco-700">Avail:{p.available_stock}</span>
                      <span className="font-bold text-amber-700">Res:{p.reserved_stock}</span>
                      <span className="font-bold text-sky-700">Sold:{p.sold_stock}</span>
                      <span className="font-bold text-crimson-700">
                        Exp:{p.expired_unsold_stock}
                      </span>
                      <span className="font-extrabold text-slate-800">= {p.initial_stock}</span>
                    </div>
                  </td>

                  <td className="px-3 py-3.5 align-top text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {!isRecalled && (
                        <>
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
                        <span className="text-[11px] font-bold text-crimson-600">Đã thu hồi</span>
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
