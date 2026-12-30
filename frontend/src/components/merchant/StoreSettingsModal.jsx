import { useEffect, useState } from 'react';
import { CheckCircle2, MapPin, Settings, Store, X } from 'lucide-react';
import { merchantApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';

const QUY_NHON_COORDS = [
  { label: 'ĐH Quy Nhơn', lat: 13.759, lng: 109.2185 },
  { label: 'Nguyễn Tất Thành', lat: 13.7667, lng: 109.2241 },
  { label: 'Khu GO! Vũng Chua', lat: 13.7538, lng: 109.2065 },
  { label: 'Chợ Lớn · Phan Bội Châu', lat: 13.7788, lng: 109.2298 },
];

function toHM(timeVal, fallback) {
  if (!timeVal) return fallback;
  const s = String(timeVal).trim();
  return /^\d{2}:\d{2}/.test(s) ? s.slice(0, 5) : fallback;
}

export default function StoreSettingsModal({ store, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    store_name: store?.store_name || '',
    address: store?.address || '',
    latitude: store?.latitude ?? 13.759,
    longitude: store?.longitude ?? 109.2185,
    open_time: toHM(store?.open_time, '06:30'),
    close_time: toHM(store?.close_time, '21:30'),
    cut_off_minutes: store?.cut_off_minutes ?? 45,
    license_url: store?.license_url || '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.close_time <= form.open_time) {
      toast.warning('Giờ đóng cửa phải lớn hơn giờ mở cửa.');
      return;
    }
    setSubmitting(true);
    try {
      await merchantApi.updateStore({
        store_name: form.store_name.trim(),
        address: form.address.trim(),
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        open_time: form.open_time,
        close_time: form.close_time,
        cut_off_minutes: Number(form.cut_off_minutes),
        license_url: form.license_url.trim() || null,
      });
      toast.success('Đã cập nhật cài đặt cửa hàng thành công!');
      if (onSaved) await onSaved();
      onClose();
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
      aria-labelledby="store-settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-slate-900 px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 id="store-settings-modal-title" className="text-base font-extrabold">
                Cài đặt Thông tin Cửa hàng
              </h3>
              <p className="text-xs text-slate-300">
                Cập nhật địa chỉ, tọa độ bản đồ TP. Quy Nhơn và khung giờ hoạt động
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl bg-white/10 p-1.5 text-white hover:bg-white/20 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          <div>
            <label
              htmlFor="store-settings-name"
              className="mb-1 block text-xs font-bold text-slate-700"
            >
              Tên cửa hàng / chi nhánh
            </label>
            <div className="relative">
              <Store className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="store-settings-name"
                type="text"
                required
                minLength={2}
                maxLength={150}
                value={form.store_name}
                onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="store-settings-address"
              className="mb-1 block text-xs font-bold text-slate-700"
            >
              Địa chỉ đón khách nhận món
            </label>
            <input
              id="store-settings-address"
              type="text"
              required
              minLength={5}
              maxLength={255}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-eco-600 focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-eco-700" />
                Tọa độ GPS trên bản đồ Quy Nhơn
              </span>
              <div className="flex flex-wrap gap-1">
                {QUY_NHON_COORDS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setForm({ ...form, latitude: p.lat, longitude: p.lng })}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:border-eco-400 hover:text-eco-800"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">Vĩ độ GPS</label>
                <input
                  type="number"
                  step="any"
                  required
                  min="-90"
                  max="90"
                  value={form.latitude}
                  onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-eco-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-600">
                  Kinh độ GPS
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  min="-180"
                  max="180"
                  value={form.longitude}
                  onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-eco-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Giờ mở cửa</label>
              <input
                type="time"
                required
                value={form.open_time}
                onChange={(e) => setForm({ ...form, open_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Giờ đóng cửa</label>
              <input
                type="time"
                required
                value={form.close_time}
                onChange={(e) => setForm({ ...form, close_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Ngừng nhận đơn trước (phút)
              </label>
              <input
                type="number"
                required
                min="15"
                max="180"
                value={form.cut_off_minutes}
                onChange={(e) => setForm({ ...form, cut_off_minutes: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-eco-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="store-settings-license"
              className="mb-1 block text-xs font-bold text-slate-700"
            >
              Liên kết chứng nhận ATVSTP / ĐKKD (tùy chọn)
            </label>
            <input
              id="store-settings-license"
              type="url"
              maxLength={255}
              value={form.license_url}
              onChange={(e) => setForm({ ...form, license_url: e.target.value })}
              placeholder="https://..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-eco-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{submitting ? 'Đang lưu...' : 'Lưu cài đặt cửa hàng'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
