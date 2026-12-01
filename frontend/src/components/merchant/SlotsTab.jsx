import React, { useState } from 'react';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import { merchantApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';
import { formatTimeHM, toLocalDateTimeInputValue } from '../../utils/format';

export default function SlotsTab({ slots = [], onChanged }) {
  const toast = useToast();
  const defaultStart = new Date(Date.now() + 60 * 60 * 1000);
  const defaultEnd = new Date(Date.now() + 150 * 60 * 1000);

  const [slotStart, setSlotStart] = useState(toLocalDateTimeInputValue(defaultStart));
  const [slotEnd, setSlotEnd] = useState(toLocalDateTimeInputValue(defaultEnd));
  const [maxOrders, setMaxOrders] = useState(10);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const handleCreateSlot = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const startDate = new Date(slotStart);
      const endDate = new Date(slotEnd);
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
      toast.success('Đã tạo khung giờ nhận hàng (Pickup Slot) mới!');
      onChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSlot = async (slot) => {
    setDeletingId(slot.id);
    try {
      await merchantApi.deleteSlot(slot.id);
      toast.success('Đã xóa khung giờ nhận hàng trống.');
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
              <h3 className="text-sm font-extrabold text-slate-900">Tạo Khung giờ mới</h3>
              <p className="text-[11px] text-slate-500">Điều phối sức chứa quầy (BR-02)</p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Bắt đầu (slot_start)</label>
            <input
              type="datetime-local"
              required
              value={slotStart}
              onChange={(e) => setSlotStart(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-eco-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Kết thúc (slot_end)</label>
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
              Sức chứa tối đa (max_orders)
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
        </form>
      </div>

      {/* Existing Slots Cards */}
      <div className="lg:col-span-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="border-b border-slate-100 pb-3 mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Danh sách Pickup Slots đang hoạt động
              </h3>
              <p className="text-xs text-slate-500">
                Chỉ có thể xóa khung giờ chưa có đơn hàng nào (<code>current_orders = 0</code>).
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
                          Ngày: {String(s.slot_date || '').slice(0, 10)} · Slot #{s.id}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={deletingId === s.id}
                        onClick={() => handleDeleteSlot(s)}
                        title={
                          current > 0
                            ? 'Không thể xóa khung giờ đang có đơn'
                            : 'Xóa khung giờ trống'
                        }
                        className="rounded-xl border border-crimson-200 bg-white p-2 text-crimson-600 transition hover:bg-crimson-50 disabled:opacity-40"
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
                            isFull
                              ? 'bg-crimson-500'
                              : pct >= 70
                                ? 'bg-amber-500'
                                : 'bg-eco-600'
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
    </div>
  );
}
