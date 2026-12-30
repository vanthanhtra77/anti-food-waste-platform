import { useMemo, useState } from 'react';
import { Banknote, BarChart3, Download, Leaf, PackageCheck, Recycle } from 'lucide-react';
import { formatCurrency, formatWeightKg } from '../../utils/format';

const METRIC_MODES = [
  { id: 'saved_kg', label: 'Thực phẩm cứu (kg)', Icon: Leaf, barColor: 'bg-eco-600' },
  { id: 'cod_revenue', label: 'Doanh thu thu hồi', Icon: Banknote, barColor: 'bg-sky-600' },
  {
    id: 'completed_orders',
    label: 'Số đơn hoàn tất',
    Icon: PackageCheck,
    barColor: 'bg-amber-500',
  },
];

export default function RescueTrendCharts({
  title = 'Biểu đồ xu hướng giải cứu 7 ngày gần nhất',
  subtitle = 'Dữ liệu tổng hợp thực tế từ các đơn hàng đã hoàn tất bàn giao',
  dailyTrends = [],
  stockBreakdown = null,
  categoryBreakdown = null,
  onExportCsv = null,
  exportLabel = 'Xuất báo cáo CSV',
}) {
  const [metric, setMetric] = useState('saved_kg');
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const safeTrends = useMemo(() => (Array.isArray(dailyTrends) ? dailyTrends : []), [dailyTrends]);

  const activeMode = METRIC_MODES.find((m) => m.id === metric) || METRIC_MODES[0];

  const maxValue = useMemo(() => {
    const vals = safeTrends.map((d) => Number(d[metric] || 0));
    return Math.max(1, ...vals);
  }, [safeTrends, metric]);

  const totals = useMemo(() => {
    return safeTrends.reduce(
      (acc, d) => ({
        saved_kg: acc.saved_kg + Number(d.saved_kg || 0),
        co2_saved_kg: acc.co2_saved_kg + Number(d.co2_saved_kg || 0),
        cod_revenue: acc.cod_revenue + Number(d.cod_revenue || 0),
        completed_orders: acc.completed_orders + Number(d.completed_orders || 0),
        free_rescue_orders: acc.free_rescue_orders + Number(d.free_rescue_orders || 0),
      }),
      { saved_kg: 0, co2_saved_kg: 0, cod_revenue: 0, completed_orders: 0, free_rescue_orders: 0 }
    );
  }, [safeTrends]);

  const formatMetricValue = (val) => {
    if (metric === 'saved_kg') return `${Number(val).toFixed(2)} kg`;
    if (metric === 'cod_revenue') return formatCurrency(val);
    return `${Number(val)} đơn`;
  };

  const formatCompactTop = (val) => {
    const num = Number(val || 0);
    if (num <= 0) return '0';
    if (metric === 'saved_kg') return `${num.toFixed(1)}kg`;
    if (metric === 'cod_revenue') {
      return num >= 1000 ? `${Math.round(num / 1000)}k` : `${num}đ`;
    }
    return String(num);
  };

  const activeHoverItem = hoveredIdx !== null ? safeTrends[hoveredIdx] : null;

  const hasRightPanel =
    Boolean(stockBreakdown) || (Array.isArray(categoryBreakdown) && categoryBreakdown.length > 0);

  return (
    <section className="grid gap-5 lg:grid-cols-12">
      {/* Main 7-Day Trend Bar Chart */}
      <div
        className={`rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 ${
          hasRightPanel ? 'lg:col-span-8' : 'lg:col-span-12'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-eco-50 text-eco-700">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">{title}</h2>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onExportCsv && (
              <button
                type="button"
                onClick={onExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-eco-200 bg-eco-50 px-3 py-1.5 text-xs font-extrabold text-eco-800 transition hover:bg-eco-100"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exportLabel}</span>
              </button>
            )}
          </div>
        </div>

        {/* Metric Switcher & 7-Day Totals */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {METRIC_MODES.map(({ id, label, Icon }) => {
              const isSelected = metric === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMetric(id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
            <span>
              7 ngày: <strong className="text-eco-700">{formatWeightKg(totals.saved_kg)}</strong> (
              {totals.co2_saved_kg.toFixed(1)} kg CO₂e)
            </span>
            <span>·</span>
            <span>
              Thu hồi:{' '}
              <strong className="text-sky-700">{formatCurrency(totals.cod_revenue)}</strong>
            </span>
          </div>
        </div>

        {/* Interactive Column Chart */}
        {safeTrends.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Chưa có dữ liệu đơn hoàn tất trong 7 ngày gần đây.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative rounded-2xl border border-slate-100 bg-slate-50/70 px-3 pt-6 pb-3 sm:px-5">
              {/* Subtle horizontal gridlines */}
              <div className="pointer-events-none absolute inset-x-4 top-6 bottom-10 flex flex-col justify-between">
                <div className="border-t border-dashed border-slate-200" />
                <div className="border-t border-dashed border-slate-200" />
                <div className="border-t border-slate-200" />
              </div>

              <div className="relative z-10 grid h-44 grid-cols-7 items-end gap-2 sm:gap-3">
                {safeTrends.map((item, idx) => {
                  const val = Number(item[metric] || 0);
                  const pct = val > 0 ? Math.max(8, Math.round((val / maxValue) * 100)) : 2;
                  const isHovered = hoveredIdx === idx;
                  return (
                    <button
                      key={item.date}
                      type="button"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onFocus={() => setHoveredIdx(idx)}
                      onBlur={() => setHoveredIdx(null)}
                      className="group flex h-full flex-col items-center justify-end gap-1.5 focus:outline-none"
                    >
                      <span
                        className={`text-[10px] font-extrabold tabular-nums transition ${
                          val > 0
                            ? isHovered
                              ? 'text-slate-900 scale-105'
                              : 'text-slate-600'
                            : 'text-slate-300'
                        }`}
                      >
                        {formatCompactTop(val)}
                      </span>
                      <div className="flex h-32 w-full max-w-[44px] items-end justify-center">
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-xl transition-all duration-300 ${
                            val > 0
                              ? `${activeMode.barColor} ${isHovered ? 'opacity-100 ring-2 ring-slate-900/15' : 'opacity-85 group-hover:opacity-100'}`
                              : 'bg-slate-200'
                          }`}
                        />
                      </div>
                      <span
                        className={`text-[10px] font-bold tabular-nums ${
                          isHovered ? 'text-eco-800' : 'text-slate-500'
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Detail Strip on Hover/Focus */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
              {activeHoverItem ? (
                <>
                  <span className="font-extrabold text-slate-900">
                    Ngày {activeHoverItem.label}:
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      {activeMode.label}:{' '}
                      <strong className="text-eco-800">
                        {formatMetricValue(activeHoverItem[metric])}
                      </strong>
                    </span>
                    <span>·</span>
                    <span>
                      Đơn hoàn tất: <strong>{activeHoverItem.completed_orders}</strong> (
                      {activeHoverItem.free_rescue_orders} suất 0đ)
                    </span>
                    <span>·</span>
                    <span>
                      CO₂e giảm: <strong>{activeHoverItem.co2_saved_kg.toFixed(2)} kg</strong>
                    </span>
                  </div>
                </>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Di chuột hoặc chạm vào từng cột ngày để xem chi tiết số đơn, suất 0đ, khối lượng
                  cứu và CO₂e ngăn phát thải.
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Companion Right Card: Stock Ratio (Merchant) or Category Breakdown (Admin) */}
      {hasRightPanel && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4 space-y-4">
          {stockBreakdown ? (
            <>
              <div className="flex items-start gap-2.5 border-b border-slate-100 pb-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Recycle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Tỷ trọng 4 trạng thái kho
                  </h3>
                  <p className="text-xs text-slate-500">
                    Theo dõi tỷ lệ giải cứu thành công so với hao hụt
                  </p>
                </div>
              </div>

              {(() => {
                const init = Math.max(1, Number(stockBreakdown.total_initial_stock || 0));
                const rows = [
                  {
                    label: 'Đã bàn giao (cứu thành công)',
                    count: Number(stockBreakdown.total_sold_stock || 0),
                    barClass: 'bg-sky-500',
                    textClass: 'text-sky-700',
                  },
                  {
                    label: 'Đang mở bán (khả dụng)',
                    count: Number(stockBreakdown.total_available_stock || 0),
                    barClass: 'bg-eco-500',
                    textClass: 'text-eco-700',
                  },
                  {
                    label: 'Khách đang giữ (chờ nhận)',
                    count: Number(stockBreakdown.total_reserved_stock || 0),
                    barClass: 'bg-amber-400',
                    textClass: 'text-amber-700',
                  },
                  {
                    label: 'Hết hạn / Thu hồi ATVSTP',
                    count: Number(stockBreakdown.total_expired_unsold_stock || 0),
                    barClass: 'bg-crimson-500',
                    textClass: 'text-crimson-700',
                  },
                ];
                return (
                  <div className="space-y-3">
                    <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
                      {rows.map((r) => (
                        <div
                          key={r.label}
                          style={{ width: `${(r.count / init) * 100}%` }}
                          className={r.barClass}
                          title={`${r.label}: ${r.count}`}
                        />
                      ))}
                    </div>

                    <div className="space-y-2.5 pt-1">
                      {rows.map((r) => {
                        const pct = Math.round((r.count / init) * 100);
                        return (
                          <div key={r.label} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-700">{r.label}</span>
                              <span className={`font-black tabular-nums ${r.textClass}`}>
                                {r.count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                style={{ width: `${pct}%` }}
                                className={`h-full rounded-full ${r.barClass}`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </>
          ) : (
            <>
              <div className="flex items-start gap-2.5 border-b border-slate-100 pb-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Leaf className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Đóng góp giải cứu theo Danh mục
                  </h3>
                  <p className="text-xs text-slate-500">
                    Khối lượng thực phẩm đã cứu theo nhóm món
                  </p>
                </div>
              </div>

              {(() => {
                const maxKg = Math.max(
                  0.1,
                  ...(categoryBreakdown || []).map((c) => Number(c.saved_kg || 0))
                );
                return (
                  <div className="space-y-3">
                    {(categoryBreakdown || []).slice(0, 6).map((cat) => {
                      const pct = Math.round((Number(cat.saved_kg || 0) / maxKg) * 100);
                      return (
                        <div key={cat.category_id} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-bold text-slate-800">
                              {cat.category_name}
                            </span>
                            <span className="shrink-0 font-black text-eco-700 tabular-nums">
                              {formatWeightKg(cat.saved_kg)} · {cat.completed_orders} đơn
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              style={{ width: `${Math.max(cat.saved_kg > 0 ? 6 : 0, pct)}%` }}
                              className="h-full rounded-full bg-gradient-to-r from-eco-600 to-teal-500 transition-all"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}
    </section>
  );
}
