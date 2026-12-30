import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { merchantApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';
import {
  formatTimeHM,
  getServerNowMs,
  parseDateMs,
  toLocalDateTimeInputValue,
} from '../../utils/format';

function formatSlotDateVN(slotDate, fallbackDateTime) {
  const raw = String(slotDate || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [yyyy, mm, dd] = raw.split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  const ms = parseDateMs(fallbackDateTime);
  if (Number.isFinite(ms)) {
    const d = new Date(ms);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(
      2,
      '0'
    )}/${d.getFullYear()}`;
  }
  return '—';
}

export default function SlotsTab({ slots = [], onChanged }) {
  const toast = useToast();

  const [slotStart, setSlotStart] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 60 * 60 * 1000))
  );
  const [slotEnd, setSlotEnd] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 150 * 60 * 1000))
  );
  const [maxOrders, setMaxOrders] = useState(10);
  const [creating, setCreating] = useState(false);
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState(null);

  useEffect(() => {
    if (!confirmDeleteSlot) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setConfirmDeleteSlot(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteSlot]);

  const handleCreateSlot = async (e) => {
    e.preventDefault();
    const startDate = new Date(slotStart);
    const endDate = new Date(slotEnd);
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime())) {
      toast.warning('Vui lòng chọn thời gian bắt đầu và kết thúc hợp lệ.');
      return;
    }
    if (startDate.getTime() <= getServerNowMs()) {
      toast.warning('Giờ bắt đầu khung nhận hàng phải ở thời điểm trong tương lai.');
      return;
    }
    if (endDate.getTime() <= startDate.getTime()) {
      toast.warning('Giờ kết thúc khung nhận hàng phải lớn hơn giờ bắt đầu.');
      return;
    }

    setCreating(true);
    try {
      const slotDateStr = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(startDate.getDate()).padStart(2, '0')}`;
      await merchantApi.createSlot({
        slot_date: slotDateStr,
        slot_start: startDate.toISOString(),
        slot_end: endDate.toISOString(),
        max_orders: Number(maxOrders),
      });
      toast.success('Đã tạo khung giờ nhận hàng mới thành công!');
      onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setCreating(false);
    }
  };

  const handleQuickCreateTemplates = async () => {
    setCreatingBatch(true);
    try {
      const now = new Date(getServerNowMs());
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(now.getDate()).padStart(2, '0')}`;
      const maxEndToday = new Date(`${todayStr}T23:50:00`).getTime();

      // Build 2 upcoming 90-minute templates starting at next clean 30-min block
      const baseMs = Math.ceil((now.getTime() + 30 * 60000) / (30 * 60000)) * (30 * 60000);
      const templates = [
        { start: new Date(baseMs), end: new Date(baseMs + 90 * 60000) },
        { start: new Date(baseMs + 90 * 60000), end: new Date(baseMs + 180 * 60000) },
      ].filter((tpl) => tpl.end.getTime() <= maxEndToday && tpl.start.getTime() > now.getTime());

      if (templates.length === 0) {
        toast.info(
          'Hôm nay đã quá sát giờ đóng cửa. Hãy chọn khung giờ cho ngày mai ở biểu mẫu phía trên.'
        );
        return;
      }

      let createdCount = 0;
      let skippedCount = 0;
      for (const tpl of templates) {
        const slotDateStr = `${tpl.start.getFullYear()}-${String(tpl.start.getMonth() + 1).padStart(
          2,
          '0'
        )}-${String(tpl.start.getDate()).padStart(2, '0')}`;
        try {
          await merchantApi.createSlot({
            slot_date: slotDateStr,
            slot_start: tpl.start.toISOString(),
            slot_end: tpl.end.toISOString(),
            max_orders: Number(maxOrders) || 10,
          });
          createdCount += 1;
        } catch (err) {
          if (err?.response?.status === 409) {
            skippedCount += 1;
          } else {
            throw err;
          }
        }
      }

      if (createdCount > 0) {
        toast.success(
          `Đã tạo nhanh ${createdCount} khung giờ mẫu hôm nay${
            skippedCount > 0 ? ` (bỏ qua ${skippedCount} khung trùng)` : ''
          }!`
        );
        onChanged();
      } else {
        toast.info('Các khung giờ mẫu sắp tới đã tồn tại sẵn trong lịch hôm nay.');
      }
    } catch (err) {
      toast.error(err);
    } finally {
      setCreatingBatch(false);
    }
  };

  const handleConfirmDeleteSlot = async () => {
    if (!confirmDeleteSlot) return;
    setDeletingId(confirmDeleteSlot.id);
    try {
      await merchantApi.deleteSlot(confirmDeleteSlot.id);
      toast.success('Đã xóa khung giờ nhận hàng trống.');
      setConfirmDeleteSlot(null);
      onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Create Slot Form */}
      <div className="lg:col-span-4">
        <form
          onSubmit={handleCreateSlot}
          className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <CalendarClock className="h-5 w-5 text-eco-700" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Tạo khung giờ nhận hàng</h3>
              <p className="text-[11px] text-slate-500">Điều phối lượt khách đến quầy nhận món</p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Giờ bắt đầu</label>
            <input
              type="datetime-local"
              required
              value={slotStart}
              onChange={(e) => setSlotStart(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-eco-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Giờ kết thúc</label>
            <input
              type="datetime-local"
              required
              value={slotEnd}
              onChange={(e) => setSlotEnd(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-eco-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Số đơn tối đa trong khung giờ
            </label>
            <input
              type="number"
              min="1"
              max="100"
              required
              value={maxOrders}
              onChange={(e) => setMaxOrders(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-eco-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-eco-700 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>{creating ? 'Đang tạo...' : 'Thêm khung giờ nhận hàng'}</span>
          </button>

          <button
            type="button"
            disabled={creatingBatch}
            onClick={handleQuickCreateTemplates}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-eco-200 bg-eco-50 py-2.5 text-xs font-extrabold text-eco-800 transition hover:bg-eco-100 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {creatingBatch ? 'Đang tạo khung giờ mẫu...' : 'Tạo nhanh 2 khung giờ mẫu hôm nay'}
            </span>
          </button>
        </form>
      </div>

      {/* Existing Slots Cards */}
      <div className="lg:col-span-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Danh sách khung giờ nhận hàng đang mở
              </h3>
              <p className="text-xs text-slate-500">
                Chỉ có thể xóa các khung giờ chưa có khách đặt đơn.
              </p>
            </div>
            <span className="rounded-full bg-eco-50 px-3 py-1 text-xs font-bold text-eco-800">
              {slots.length} khung giờ
            </span>
          </div>

          {slots.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              Chưa có khung giờ nhận hàng nào cho hôm nay.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {slots.map((s) => {
                const current = Number(s.current_orders || 0);
                const max = Math.max(1, Number(s.max_orders || 1));
                const pct = Math.min(100, Math.round((current / max) * 100));
                const isFull = current >= max;

                return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-black text-slate-900">
                          {formatTimeHM(s.slot_start)} — {formatTimeHM(s.slot_end)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Ngày: {formatSlotDateVN(s.slot_date, s.slot_start)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={deletingId === s.id || current > 0}
                        onClick={() => setConfirmDeleteSlot(s)}
                        aria-label={
                          current > 0
                            ? 'Không thể xóa khung giờ đang có đơn'
                            : 'Xóa khung giờ trống'
                        }
                        title={
                          current > 0
                            ? 'Không thể xóa khung giờ đang có đơn'
                            : 'Xóa khung giờ trống'
                        }
                        className="rounded-xl border border-crimson-200 bg-white p-2 text-crimson-600 transition hover:bg-crimson-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-600">Công suất quầy</span>
                        <span className={isFull ? 'text-crimson-600' : 'text-eco-700'}>
                          {current} / {max} đơn ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full transition-all ${
                            isFull ? 'bg-crimson-500' : pct >= 70 ? 'bg-amber-500' : 'bg-eco-600'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {/* Confirm Delete Slot Modal */}
      {confirmDeleteSlot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-slot-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-crimson-600 px-6 py-4 text-white">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                <h4 id="delete-slot-modal-title" className="text-base font-extrabold">
                  Xác nhận xóa khung giờ
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteSlot(null)}
                aria-label="Đóng"
                className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs leading-relaxed text-slate-700">
                Bạn có chắc chắn muốn xóa khung giờ nhận hàng{' '}
                <strong>
                  {formatTimeHM(confirmDeleteSlot.slot_start)} —{' '}
                  {formatTimeHM(confirmDeleteSlot.slot_end)}
                </strong>{' '}
                (ngày {formatSlotDateVN(confirmDeleteSlot.slot_date, confirmDeleteSlot.slot_start)})
                không? Hành động này không thể hoàn tác.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSlot(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={deletingId === confirmDeleteSlot.id}
                  onClick={handleConfirmDeleteSlot}
                  className="rounded-xl bg-crimson-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-crimson-700 disabled:opacity-50"
                >
                  {deletingId === confirmDeleteSlot.id ? 'Đang xóa...' : 'Xác nhận xóa'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
