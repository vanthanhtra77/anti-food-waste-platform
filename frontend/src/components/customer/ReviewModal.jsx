import React, { useState } from 'react';
import { Star, X } from 'lucide-react';
import { ordersApi } from '../../api/endpoints';
import { useToast } from '../../context/ToastContext';

export default function ReviewModal({ order, onClose, onSubmitted }) {
  const toast = useToast();
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await ordersApi.submitReview({
        order_id: order.id,
        rating,
        comment: comment.trim(),
      });
      toast.success('Cảm ơn bạn đã đánh giá chất lượng thực phẩm & dịch vụ cửa hàng!');
      onSubmitted();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between bg-eco-700 px-6 py-4 text-white">
          <div>
            <h3 className="text-base font-extrabold">Đánh giá đơn giải cứu</h3>
            <p className="text-xs text-emerald-100">
              {order.store_name} · {order.order_code}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="text-center">
            <p className="text-xs font-bold text-slate-600">{order.product_name}</p>
            <div className="mt-3 flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = star <= (hoverRating || rating);
                return (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(star)}
                    className="p-1 transition-transform hover:scale-110"
                  >
                    <Star
                      className={`h-8 w-8 ${
                        active ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs font-semibold text-amber-700">
              {rating === 5 && 'Tuyệt vời — Thực phẩm tươi ngon, phục vụ nhanh!'}
              {rating === 4 && 'Tốt — Rất đáng ủng hộ chống lãng phí.'}
              {rating === 3 && 'Ổn — Chất lượng đạt yêu cầu.'}
              {rating === 2 && 'Cần cải thiện chất lượng / quy trình nhận món.'}
              {rating === 1 && 'Chưa hài lòng.'}
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Nhận xét của bạn (không bắt buộc)
            </label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Chia sẻ trải nghiệm chất lượng món ăn và quy trình đối soát QR tại quầy..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-800 focus:border-eco-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Để sau
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-eco-700 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
            >
              {submitting ? 'Đang gửi...' : 'Gửi đánh giá'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
