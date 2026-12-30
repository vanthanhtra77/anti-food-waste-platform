import { MessageSquareQuote, Package, Star, User } from 'lucide-react';
import { formatDateTimeVN } from '../../utils/format';

export default function StoreReviewsTab({ reviewsData }) {
  const items = Array.isArray(reviewsData?.items) ? reviewsData.items : [];
  const reviewCount = Number(reviewsData?.review_count ?? items.length);
  const avgRating =
    reviewsData?.avg_rating !== null && reviewsData?.avg_rating !== undefined
      ? Number(reviewsData.avg_rating)
      : null;
  const distribution = reviewsData?.rating_distribution || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Rating Summary & Star Distribution */}
      <div className="lg:col-span-4">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-base font-extrabold text-slate-900">Uy tín & Đánh giá Cửa hàng</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Tổng hợp nhận xét thực tế từ khách hàng đã hoàn tất nhận món tại quầy.
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 text-center">
            <div className="text-4xl font-black text-slate-900 tabular-nums">
              {avgRating !== null ? avgRating.toFixed(1) : '—'}
              <span className="text-base font-bold text-slate-400"> / 5</span>
            </div>
            <div className="mt-2 flex items-center justify-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`h-5 w-5 ${
                    avgRating !== null && star <= Math.round(avgRating)
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-300'
                  }`}
                />
              ))}
            </div>
            <p className="mt-2 text-xs font-bold text-amber-900">
              {reviewCount > 0 ? `${reviewCount} lượt đánh giá hiển thị` : 'Chưa có đánh giá nào'}
            </p>
          </div>

          <div className="space-y-2.5">
            {[5, 4, 3, 2, 1].map((star) => {
              const cnt = Number(distribution[star] || 0);
              const pct = reviewCount > 0 ? Math.round((cnt / reviewCount) * 100) : 0;
              return (
                <div key={star} className="flex items-center gap-2.5 text-xs">
                  <span className="inline-flex w-10 shrink-0 items-center justify-end gap-0.5 font-bold text-slate-700">
                    {star}
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  </span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-amber-400 transition-all"
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right font-semibold text-slate-500 tabular-nums">
                    {cnt} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: Customer Feedback Cards */}
      <div className="lg:col-span-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-extrabold text-slate-900">
              Nhận xét gần đây từ khách hàng ({items.length})
            </h3>
          </div>

          {items.length === 0 ? (
            <div className="py-12 text-center">
              <MessageSquareQuote className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-bold text-slate-700">
                Cửa hàng chưa nhận được đánh giá nào
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Các đánh giá từ đơn hàng đã hoàn tất bàn giao sẽ tự động hiển thị tại đây.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-eco-100 text-eco-700">
                        <User className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          {rev.customer_name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatDateTimeVN(rev.created_at)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`h-3.5 w-3.5 ${
                            s <= rev.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                          }`}
                        />
                      ))}
                      <span className="ml-1 text-xs font-black text-amber-800">{rev.rating}.0</span>
                    </div>
                  </div>

                  <div className="inline-flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                    <span className="rounded-lg bg-white border border-slate-200 px-2 py-0.5 font-mono font-bold text-slate-700">
                      {rev.order_code}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Package className="h-3.5 w-3.5 text-eco-600" />
                      {rev.product_name}
                    </span>
                  </div>

                  {rev.comment ? (
                    <p className="text-xs leading-relaxed text-slate-700">
                      &ldquo;{rev.comment}&rdquo;
                    </p>
                  ) : (
                    <p className="text-xs italic text-slate-400">
                      Khách hàng chấm điểm sao mà không để lại nhận xét văn bản.
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
