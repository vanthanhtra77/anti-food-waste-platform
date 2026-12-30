import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FolderKanban,
  Leaf,
  Lock,
  MapPin,
  MessageSquareText,
  Plus,
  Recycle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  Unlock,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { adminApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';
import RescueTrendCharts from '../components/analytics/RescueTrendCharts';
import { downloadCsv } from '../utils/exportCsv';
import {
  formatCurrency,
  formatDateTimeVN,
  formatRoleLabel,
  formatWeightKg,
  getServerNowMs,
  parseDateMs,
  STORE_APPROVAL_META,
} from '../utils/format';

const DEFAULT_WAIVED_REASON =
  'Khách hàng cung cấp bằng chứng sự cố bất khả kháng (mưa bão / cửa hàng đóng sớm)';

function isSafeHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

const ADMIN_TABS = [
  { id: 'stores', label: 'Kiểm duyệt Cửa hàng', Icon: Store },
  { id: 'categories', label: 'Quản lý Danh mục', Icon: FolderKanban },
  { id: 'penalties', label: 'Khiếu nại & Miễn giảm phạt', Icon: ShieldAlert },
  { id: 'reviews', label: 'Kiểm duyệt Đánh giá', Icon: MessageSquareText },
  { id: 'users', label: 'Quản lý Tài khoản', Icon: Users },
];

const REVIEW_FILTER_LABELS = {
  ALL: 'Tất cả',
  VISIBLE: 'Đang hiển thị',
  HIDDEN_BY_ADMIN: 'Đã ẩn',
};

const PENALTY_FILTER_LABELS = {
  ALL: 'Tất cả',
  ACTIVE: 'Đang hiệu lực',
  SERVED: 'Đã chấp hành',
  WAIVED: 'Đã miễn giảm',
};

const PENALTY_STATUS_META = {
  ACTIVE: {
    label: 'Đang hiệu lực',
    badgeClass: 'border-crimson-200 bg-crimson-50 text-crimson-700',
  },
  SERVED: {
    label: 'Đã chấp hành',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  WAIVED: {
    label: 'Đã miễn giảm',
    badgeClass: 'border-eco-200 bg-eco-50 text-eco-800',
  },
};

const VIOLATION_TYPE_META = {
  NO_SHOW: {
    label: 'Không đến nhận hàng',
    badgeClass: 'bg-crimson-50 text-crimson-700',
  },
  LATE_CANCEL: {
    label: 'Hủy đơn sát giờ',
    badgeClass: 'bg-amber-50 text-amber-800',
  },
};

export default function AdminPortalPage() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('stores');
  const [loading, setLoading] = useState(true);

  const [dashboard, setDashboard] = useState(null);
  const [stores, setStores] = useState([]);
  const [categories, setCategories] = useState([]);
  const [penalties, setPenalties] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [usersList, setUsersList] = useState([]);

  const [storeFilter, setStoreFilter] = useState('ALL');
  const [penaltyFilter, setPenaltyFilter] = useState('ALL');
  const [reviewFilter, setReviewFilter] = useState('ALL');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userSearch, setUserSearch] = useState('');

  // Category Form State
  const [catForm, setCatForm] = useState({ id: null, name: '', description: '', is_active: true });
  const [savingCat, setSavingCat] = useState(false);

  // Action confirmation modal & loading guard (Store approval / Category delete)
  const [confirmAction, setConfirmAction] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // Waive Penalty Modal State
  const [waivingPenalty, setWaivingPenalty] = useState(null);
  const [waivedReason, setWaivedReason] = useState(DEFAULT_WAIVED_REASON);
  const [submittingWaive, setSubmittingWaive] = useState(false);

  useEffect(() => {
    if (!waivingPenalty && !confirmAction) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (waivingPenalty) setWaivingPenalty(null);
        if (confirmAction) setConfirmAction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [waivingPenalty, confirmAction]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, storesRes, catsRes, penRes, revRes, usrRes] = await Promise.all([
        adminApi.getDashboard(),
        adminApi.getStores(),
        adminApi.getCategories(),
        adminApi.getPenalties(),
        adminApi.getReviews().catch(() => []),
        adminApi.getUsers().catch(() => []),
      ]);
      setDashboard(dashRes);
      setStores(storesRes || []);
      setCategories(catsRes || []);
      setPenalties(penRes || []);
      setReviews(revRes || []);
      setUsersList(usrRes || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Support deep-link ?tab= and EcoBot quick navigation events across Admin tabs
  useEffect(() => {
    const validTabIds = new Set(ADMIN_TABS.map((t) => t.id));
    const applyTabNavigation = (tabId) => {
      if (!validTabIds.has(tabId)) return;
      setActiveTab(tabId);
      if (tabId === 'stores') setStoreFilter('PENDING_APPROVAL');
      if (tabId === 'penalties') setPenaltyFilter('ACTIVE');
    };

    const params = new URLSearchParams(window.location.search);
    const initialTab = params.get('tab');
    if (initialTab && validTabIds.has(initialTab)) {
      applyTabNavigation(initialTab);
    }

    const handleAdminTabEvent = (e) => {
      const targetTab = e?.detail?.tab;
      if (targetTab) applyTabNavigation(targetTab);
    };
    window.addEventListener('ecorescue:admin-tab', handleAdminTabEvent);
    return () => window.removeEventListener('ecorescue:admin-tab', handleAdminTabEvent);
  }, []);

  const pendingStoresCount = useMemo(
    () => stores.filter((s) => s.approval_status === 'PENDING_APPROVAL').length,
    [stores]
  );

  const activePenaltiesCount = useMemo(
    () => penalties.filter((p) => p.status === 'ACTIVE').length,
    [penalties]
  );

  const filteredStores = useMemo(() => {
    if (storeFilter === 'ALL') return stores;
    return stores.filter((s) => s.approval_status === storeFilter);
  }, [stores, storeFilter]);

  const filteredPenalties = useMemo(() => {
    if (penaltyFilter === 'ALL') return penalties;
    return penalties.filter((p) => p.status === penaltyFilter);
  }, [penalties, penaltyFilter]);

  const filteredReviews = useMemo(() => {
    if (reviewFilter === 'ALL') return reviews;
    return reviews.filter((r) => r.status === reviewFilter);
  }, [reviews, reviewFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return usersList.filter((u) => {
      if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        String(u.full_name || '')
          .toLowerCase()
          .includes(q) ||
        String(u.email || '')
          .toLowerCase()
          .includes(q) ||
        String(u.phone || '')
          .toLowerCase()
          .includes(q)
      );
    });
  }, [usersList, userRoleFilter, userSearch]);

  const requestStoreStatusConfirm = (store, nextStatus) => {
    const statusLabel = STORE_APPROVAL_META[nextStatus]?.label || nextStatus;
    const isDestructive = nextStatus === 'REJECTED' || nextStatus === 'SUSPENDED';
    setConfirmAction({
      type: 'store',
      key: `store-${store.id}`,
      store,
      nextStatus,
      isDestructive,
      title: `Xác nhận ${
        nextStatus === 'APPROVED'
          ? 'phê duyệt'
          : nextStatus === 'REJECTED'
            ? 'từ chối hồ sơ'
            : 'tạm đình chỉ'
      } cửa hàng`,
      description: `Bạn có chắc chắn muốn chuyển cửa hàng "${store.store_name}" sang trạng thái "${statusLabel}" không?`,
      confirmLabel:
        nextStatus === 'APPROVED'
          ? 'Xác nhận phê duyệt'
          : nextStatus === 'REJECTED'
            ? 'Xác nhận từ chối'
            : 'Xác nhận tạm đình chỉ',
    });
  };

  const requestCategoryDeleteConfirm = (cat) => {
    setConfirmAction({
      type: 'category-delete',
      key: `cat-${cat.id}`,
      cat,
      isDestructive: true,
      title: 'Xác nhận xóa / tạm ẩn danh mục',
      description: `Bạn có chắc chắn muốn xóa hoặc tạm ẩn danh mục "${cat.name}" khỏi hệ thống không?`,
      confirmLabel: 'Xác nhận Xóa / Ẩn',
    });
  };

  const requestReviewStatusConfirm = (review, nextStatus) => {
    const isHiding = nextStatus === 'HIDDEN_BY_ADMIN';
    setConfirmAction({
      type: 'review-status',
      key: `review-${review.id}`,
      review,
      nextStatus,
      isDestructive: isHiding,
      title: isHiding ? 'Xác nhận ẩn đánh giá' : 'Xác nhận khôi phục đánh giá',
      description: isHiding
        ? `Đánh giá #${review.id} của "${review.customer_name}" cho đơn ${review.order_code} sẽ bị ẩn khỏi cửa hàng và không còn tính vào điểm trung bình.`
        : `Đánh giá #${review.id} của "${review.customer_name}" sẽ được hiển thị trở lại công khai cho cửa hàng "${review.store_name}".`,
      confirmLabel: isHiding ? 'Xác nhận ẩn' : 'Khôi phục hiển thị',
    });
  };

  const requestUserStatusConfirm = (targetUser, nextStatus) => {
    const isLocking = nextStatus === 'LOCKED';
    setConfirmAction({
      type: 'user-status',
      key: `user-${targetUser.id}`,
      targetUser,
      nextStatus,
      isDestructive: isLocking,
      title: isLocking ? 'Xác nhận khóa tài khoản' : 'Xác nhận mở khóa tài khoản',
      description: isLocking
        ? `Tài khoản "${targetUser.full_name}" (${targetUser.email}) sẽ bị khóa đăng nhập ngay lập tức cho tới khi quản trị viên mở khóa lại.`
        : `Tài khoản "${targetUser.full_name}" (${targetUser.email}) sẽ được khôi phục quyền đăng nhập bình thường.`,
      confirmLabel: isLocking ? 'Xác nhận khóa' : 'Xác nhận mở khóa',
    });
  };

  const handleExecuteConfirmAction = async () => {
    if (!confirmAction) return;
    setBusyId(confirmAction.key);
    try {
      if (confirmAction.type === 'store') {
        const { store, nextStatus } = confirmAction;
        await adminApi.updateStoreApproval(store.id, nextStatus);
        const statusLabel = STORE_APPROVAL_META[nextStatus]?.label || nextStatus;
        toast.success(
          `Đã cập nhật cửa hàng "${store.store_name}" sang trạng thái "${statusLabel}".`
        );
      } else if (confirmAction.type === 'category-delete') {
        const { cat } = confirmAction;
        await adminApi.deleteCategory(cat.id);
        toast.success(`Đã xóa / tạm ẩn danh mục "${cat.name}".`);
      } else if (confirmAction.type === 'review-status') {
        const { review, nextStatus } = confirmAction;
        await adminApi.updateReviewStatus(review.id, nextStatus);
        toast.success(
          nextStatus === 'HIDDEN_BY_ADMIN'
            ? `Đã ẩn đánh giá #${review.id} khỏi hiển thị công khai.`
            : `Đã khôi phục hiển thị đánh giá #${review.id}.`
        );
      } else if (confirmAction.type === 'user-status') {
        const { targetUser, nextStatus } = confirmAction;
        await adminApi.updateUserStatus(targetUser.id, nextStatus);
        toast.success(
          nextStatus === 'LOCKED'
            ? `Đã khóa tài khoản "${targetUser.full_name}".`
            : `Đã mở khóa tài khoản "${targetUser.full_name}".`
        );
      }
      setConfirmAction(null);
      await loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    const trimmedName = catForm.name.trim();
    if (!trimmedName) {
      toast.warning('Tên danh mục không được để trống.');
      return;
    }
    setSavingCat(true);
    try {
      if (catForm.id) {
        await adminApi.updateCategory(catForm.id, {
          name: trimmedName,
          description: catForm.description.trim() || null,
          is_active: catForm.is_active,
        });
        toast.success(`Đã cập nhật danh mục "${trimmedName}".`);
      } else {
        await adminApi.createCategory({
          name: trimmedName,
          description: catForm.description.trim() || null,
          is_active: true,
        });
        toast.success(`Đã thêm danh mục "${trimmedName}".`);
      }
      setCatForm({ id: null, name: '', description: '', is_active: true });
      await loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingCat(false);
    }
  };

  const handleOpenWaiveModal = (penalty) => {
    setWaivedReason(DEFAULT_WAIVED_REASON);
    setWaivingPenalty(penalty);
  };

  const handleConfirmWaive = async (e) => {
    e.preventDefault();
    if (!waivingPenalty) return;
    const trimmedReason = waivedReason.trim();
    if (trimmedReason.length < 3) {
      toast.warning('Vui lòng nhập căn cứ miễn giảm phạt tối thiểu 3 ký tự.');
      return;
    }
    setSubmittingWaive(true);
    try {
      const res = await adminApi.waivePenalty(waivingPenalty.id, trimmedReason);
      if (res?.user_unlocked) {
        toast.success(
          `Đã miễn giảm vi phạm #${waivingPenalty.id}! Số vi phạm còn lại trong 30 ngày: ${res.remaining_active_violations_30d}/3 — Đã mở khóa tài khoản khách hàng ngay lập tức!`,
          'Mở khóa tài khoản thành công'
        );
      } else {
        toast.success(
          `Đã miễn giảm vi phạm #${waivingPenalty.id}. Số vi phạm đang hiệu lực còn lại: ${
            res?.remaining_active_violations_30d ?? '?'
          }/3.`
        );
      }
      setWaivingPenalty(null);
      await loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmittingWaive(false);
    }
  };

  const totalSavedKg = Number(dashboard?.total_saved_kg ?? 0);
  const totalCodRecovered = Number(dashboard?.total_cod_recovered ?? 0);
  const totalUsers = Number(dashboard?.total_users ?? 0);
  const lockedCustomers = Number(dashboard?.locked_customers_count ?? 0);
  const topStores = Array.isArray(dashboard?.top_stores) ? dashboard.top_stores : [];

  const totalSoldStock = Number(dashboard?.total_sold_stock ?? 0);
  const totalExpiredStock = Number(dashboard?.total_expired_unsold_stock ?? 0);
  const zeroWasteRate =
    dashboard?.zero_waste_rate !== undefined && dashboard?.zero_waste_rate !== null
      ? Number(dashboard.zero_waste_rate)
      : totalSoldStock + totalExpiredStock > 0
        ? Math.round((totalSoldStock / (totalSoldStock + totalExpiredStock)) * 1000) / 10
        : 0;
  const zeroWasteRateLabel = `${zeroWasteRate.toFixed(1).replace(/\.0$/, '')}%`;

  const handleExportAdminCsv = () => {
    const headers = [
      'ID Cửa hàng',
      'Tên cửa hàng',
      'Địa chỉ',
      'Chủ sở hữu',
      'Email',
      'Trạng thái duyệt',
      'Đơn hoàn tất',
      'Thực phẩm cứu (kg)',
      'CO2e giảm (kg)',
      'Doanh thu thu hồi (VNĐ)',
      'Điểm đánh giá TB',
    ];
    const rows = stores.map((s) => {
      const savedKg = Number(s.stats?.total_saved_kg ?? 0);
      return [
        s.id,
        s.store_name,
        s.address || '',
        s.owner_name || '',
        s.owner_email || '',
        STORE_APPROVAL_META[s.approval_status]?.label || s.approval_status,
        Number(s.stats?.completed_orders ?? 0),
        savedKg.toFixed(2),
        (savedKg * 2.5).toFixed(2),
        Number(s.stats?.total_cod_revenue ?? 0),
        s.stats?.avg_rating ?? '',
      ];
    });
    downloadCsv('ecorescue-quynhon-bao-cao-cua-hang.csv', headers, rows);
    toast.success(`Đã xuất báo cáo CSV tổng hợp ${rows.length} cửa hàng đối tác tại Quy Nhơn.`);
  };

  if (!dashboard && loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-900/90 p-6" />
        <div className="flex gap-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 w-44 animate-pulse rounded-xl bg-slate-200" />
          ))}
        </div>
        <div className="h-96 animate-pulse rounded-3xl border border-slate-200 bg-white" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Platform KPI Dashboard */}
      <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-eco-900 to-eco-800 p-6 text-white shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/20 text-emerald-300">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight">
                Trung tâm Quản trị &amp; Điều hành EcoRescue · TP. Quy Nhơn
              </h1>
              <p className="text-xs text-emerald-100/80">
                Giám sát hiệu quả chống lãng phí toàn sàn, kiểm duyệt hồ sơ ATVSTP đối tác & xét
                duyệt khiếu nại người dùng
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới số liệu</span>
          </button>
        </div>

        {/* KPI Cards */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Thực phẩm giải cứu</span>
              <Leaf className="h-4 w-4 text-emerald-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {formatWeightKg(totalSavedKg)}
            </div>
            <div className="text-[11px] text-emerald-200/80">
              ≈ {(totalSavedKg * 2.5).toFixed(2)} kg CO₂e
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-300/30 bg-emerald-500/20 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Tỷ lệ giải cứu thành công</span>
              <Recycle className="h-4 w-4 text-emerald-200" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-emerald-200">
              {zeroWasteRateLabel}
            </div>
            <div className="text-[11px] text-emerald-100/80">Chống lãng phí toàn sàn</div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Doanh thu tiền mặt thu hồi</span>
              <Banknote className="h-4 w-4 text-amber-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {formatCurrency(totalCodRecovered)}
            </div>
            <div className="text-[11px] text-emerald-200/80">Toàn hệ thống</div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Cửa hàng đối tác</span>
              <Store className="h-4 w-4 text-sky-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">{stores.length}</div>
            <div className="text-[11px] font-bold text-amber-300">
              {pendingStoresCount} hồ sơ chờ duyệt
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Thành viên hệ thống</span>
              <Users className="h-4 w-4 text-indigo-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">{totalUsers}</div>
            <div className="text-[11px] text-emerald-200/80">Khách hàng · Đối tác · Quản trị</div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Vi phạm đang hiệu lực</span>
              <Lock className="h-4 w-4 text-rose-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-rose-300">
              {dashboard?.active_penalties_count ?? activePenaltiesCount}
            </div>
            <div className="text-[11px] text-rose-200">{lockedCustomers} tài khoản tạm khóa</div>
          </div>
        </div>

        {/* Top Rescuing Stores Strip */}
        {topStores.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-4 py-2.5 text-xs">
            <span className="font-bold text-amber-300">Top cửa hàng giải cứu tại Quy Nhơn:</span>
            {topStores.slice(0, 4).map((ts, idx) => (
              <span
                key={ts.id || ts.store_id || idx}
                className="rounded-full bg-white/10 px-3 py-1 font-semibold text-emerald-50"
              >
                #{idx + 1} {ts.store_name} ({formatWeightKg(ts.saved_kg ?? ts.total_saved_kg ?? 0)})
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Platform 7-Day Trend Charts & Category Breakdown */}
      <RescueTrendCharts
        title="Biểu đồ tác động giải cứu 7 ngày toàn TP. Quy Nhơn"
        subtitle="Tổng hợp khối lượng cứu, CO₂e ngăn phát thải, doanh thu thu hồi và đóng góp theo ngành hàng"
        dailyTrends={dashboard?.daily_trends || []}
        categoryBreakdown={dashboard?.category_breakdown || []}
        onExportCsv={handleExportAdminCsv}
        exportLabel="Xuất CSV toàn sàn"
      />

      {/* Admin Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {ADMIN_TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                active
                  ? 'bg-eco-700 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {id === 'stores' && pendingStoresCount > 0 && (
                <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-900">
                  {pendingStoresCount}
                </span>
              )}
              {id === 'penalties' && activePenaltiesCount > 0 && (
                <span className="rounded-full bg-crimson-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                  {activePenaltiesCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: STORE MODERATION */}
      {activeTab === 'stores' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Kiểm duyệt Hồ sơ Cửa hàng Đối tác tại Quy Nhơn
              </h2>
              <p className="text-xs text-slate-500">
                Chỉ các cửa hàng đã được phê duyệt hoạt động mới hiển thị trên bản đồ tìm kiếm của
                khách hàng.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStoreFilter(st)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    storeFilter === st
                      ? 'bg-eco-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st === 'ALL' ? 'Tất cả' : STORE_APPROVAL_META[st]?.label || st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3">Cửa hàng & Vị trí Quy Nhơn</th>
                  <th className="px-3 py-3">Chủ sở hữu</th>
                  <th className="px-3 py-3">Hồ sơ ATVSTP & Giờ nhận đơn</th>
                  <th className="px-3 py-3">Trạng thái</th>
                  <th className="px-3 py-3 text-right">Hành động duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStores.map((s) => {
                  const meta =
                    STORE_APPROVAL_META[s.approval_status] || STORE_APPROVAL_META.PENDING_APPROVAL;
                  const hasCoords =
                    s.latitude !== undefined &&
                    s.latitude !== null &&
                    s.longitude !== undefined &&
                    s.longitude !== null &&
                    Number.isFinite(Number(s.latitude)) &&
                    Number.isFinite(Number(s.longitude));
                  const mapsUrl = hasCoords
                    ? `https://www.google.com/maps/search/?api=1&query=${s.latitude},${s.longitude}`
                    : s.address
                      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address)}`
                      : null;

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-extrabold text-slate-900">
                          #{s.id} · {s.store_name}
                        </div>
                        <div className="mt-1 flex items-start gap-1 text-[11px] text-slate-600">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-eco-600" />
                          <span>{s.address || 'TP. Quy Nhơn, Bình Định'}</span>
                        </div>
                        {mapsUrl && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-full border border-eco-200 bg-eco-50 px-2.5 py-0.5 text-[10px] font-bold text-eco-800 hover:bg-eco-100"
                            >
                              <ExternalLink className="h-2.5 w-2.5" />
                              <span>Xem trên Google Maps</span>
                            </a>
                            {hasCoords && (
                              <span className="font-mono text-[10px] text-slate-400">
                                {Number(s.latitude).toFixed(4)}, {Number(s.longitude).toFixed(4)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-bold text-slate-800">
                          {s.owner_name || s.owner_full_name || 'Chủ quán'}
                        </div>
                        <div className="text-[11px] text-slate-500">{s.owner_email || '—'}</div>
                        <div className="text-[11px] text-slate-500">{s.owner_phone || ''}</div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        {isSafeHttpUrl(s.license_url) ? (
                          <a
                            href={s.license_url.trim()}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-eco-700 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Xem chứng nhận ATVSTP</span>
                          </a>
                        ) : s.license_url ? (
                          <span className="text-slate-500">Liên kết hồ sơ không hợp lệ</span>
                        ) : (
                          <span className="text-slate-400">Chưa bổ sung hồ sơ</span>
                        )}
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Ngừng nhận đơn trước đóng cửa: {s.cut_off_minutes} phút
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-top text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {s.approval_status !== 'APPROVED' && (
                            <button
                              type="button"
                              disabled={busyId === `store-${s.id}`}
                              onClick={() => requestStoreStatusConfirm(s, 'APPROVED')}
                              className="inline-flex items-center gap-1 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-eco-800 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Phê duyệt</span>
                            </button>
                          )}
                          {s.approval_status === 'PENDING_APPROVAL' && (
                            <button
                              type="button"
                              disabled={busyId === `store-${s.id}`}
                              onClick={() => requestStoreStatusConfirm(s, 'REJECTED')}
                              className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-3 py-1.5 text-[11px] font-bold text-crimson-700 hover:bg-crimson-100 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Từ chối</span>
                            </button>
                          )}
                          {s.approval_status === 'APPROVED' && (
                            <button
                              type="button"
                              disabled={busyId === `store-${s.id}`}
                              onClick={() => requestStoreStatusConfirm(s, 'SUSPENDED')}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <span>Tạm đình chỉ</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredStores.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Không có cửa hàng nào trong bộ lọc này.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CATEGORIES CRUD */}
      {activeTab === 'categories' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <form
              onSubmit={handleSaveCategory}
              className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-extrabold text-slate-900">
                  {catForm.id ? `Chỉnh sửa danh mục #${catForm.id}` : 'Thêm danh mục mới'}
                </h3>
                {catForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setCatForm({ id: null, name: '', description: '', is_active: true })
                    }
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    Hủy sửa
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="admin-cat-name"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Tên danh mục
                </label>
                <input
                  id="admin-cat-name"
                  type="text"
                  required
                  maxLength={50}
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  placeholder="VD: Thực phẩm chay & Hữu cơ"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-cat-desc"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Mô tả
                </label>
                <textarea
                  id="admin-cat-desc"
                  rows={3}
                  maxLength={255}
                  value={catForm.description}
                  onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                  placeholder="Mô tả nhóm thực phẩm..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs focus:border-eco-600 focus:outline-none"
                />
              </div>

              {catForm.id && (
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={catForm.is_active}
                    onChange={(e) => setCatForm({ ...catForm, is_active: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-eco-700"
                  />
                  <span>Đang hiển thị trên hệ thống</span>
                </label>
              )}

              <button
                type="submit"
                disabled={savingCat}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-eco-700 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
              >
                {catForm.id ? <CheckCircle2 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                <span>
                  {savingCat ? 'Đang lưu...' : catForm.id ? 'Cập nhật danh mục' : 'Tạo danh mục'}
                </span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-8">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="mb-4 border-b border-slate-100 pb-3 text-sm font-extrabold text-slate-900">
                Danh sách Danh mục Ngành hàng ({categories.length})
              </h3>
              <div className="space-y-2.5">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">{cat.name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            cat.is_active
                              ? 'bg-eco-100 text-eco-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {cat.is_active ? 'Đang hoạt động' : 'Đã tạm ẩn'}
                        </span>
                      </div>
                      {cat.description && (
                        <p className="mt-1 text-xs text-slate-500">{cat.description}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCatForm({
                            id: cat.id,
                            name: cat.name,
                            description: cat.description || '',
                            is_active: Boolean(cat.is_active),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `cat-${cat.id}`}
                        onClick={() => requestCategoryDeleteConfirm(cat)}
                        className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-2.5 py-1.5 text-xs font-bold text-crimson-700 hover:bg-crimson-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Xóa / Ẩn</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PENALTY LOGS & WAIVER */}
      {activeTab === 'penalties' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Nhật ký Vi phạm & Xét duyệt Miễn giảm phạt
              </h2>
              <p className="text-xs text-slate-500">
                Khi quản trị viên duyệt <strong>Miễn giảm phạt</strong> và tổng số vi phạm đang hiệu
                lực trong 30 ngày của khách hàng giảm xuống dưới 3 lần, tài khoản sẽ tự động được mở
                khóa ngay lập tức.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'ACTIVE', 'SERVED', 'WAIVED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setPenaltyFilter(st)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    penaltyFilter === st
                      ? 'bg-eco-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {PENALTY_FILTER_LABELS[st] || st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3">Khách hàng</th>
                  <th className="px-3 py-3">Đơn hàng & Lý do vi phạm</th>
                  <th className="px-3 py-3">Thời điểm ghi nhận</th>
                  <th className="px-3 py-3">Trạng thái xử lý</th>
                  <th className="px-3 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPenalties.map((p) => {
                  const isActive = p.status === 'ACTIVE';
                  const isServed = p.status === 'SERVED';
                  const statusMeta = PENALTY_STATUS_META[p.status] || {
                    label: p.status,
                    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
                  };
                  const customerLocked =
                    typeof p.is_customer_locked === 'boolean'
                      ? p.is_customer_locked
                      : Boolean(p.penalty_until && parseDateMs(p.penalty_until) > getServerNowMs());
                  const violationMeta = VIOLATION_TYPE_META[p.violation_type] || {
                    label: p.violation_type,
                    badgeClass: 'bg-amber-50 text-amber-800',
                  };

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-extrabold text-slate-900">
                          {p.customer_name || p.full_name || `Khách hàng #${p.customer_id}`}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {p.customer_email || p.email}
                        </div>
                        {customerLocked && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-crimson-100 px-2 py-0.5 text-[10px] font-bold text-crimson-700">
                            <Lock className="h-2.5 w-2.5" />
                            Tạm khóa đến {formatDateTimeVN(p.penalty_until)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-mono font-bold text-slate-800">
                          {p.order_code || `Đơn #${p.order_id}`}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded-md px-2 py-0.5 text-[10px] font-extrabold ${violationMeta.badgeClass}`}
                        >
                          {violationMeta.label}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-top text-slate-600">
                        {formatDateTimeVN(p.created_at)}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                        {p.waived_reason && (
                          <p className="mt-1 max-w-xs text-[11px] italic text-slate-500">
                            Lý do miễn giảm: {p.waived_reason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top text-right">
                        {isActive ? (
                          <button
                            type="button"
                            onClick={() => handleOpenWaiveModal(p)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm hover:bg-eco-800"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            <span>Miễn giảm phạt</span>
                          </button>
                        ) : isServed ? (
                          <span className="text-[11px] font-semibold text-slate-500">
                            Đã chấp hành xong
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-eco-700">
                            Đã miễn giảm {p.waived_at ? `· ${formatDateTimeVN(p.waived_at)}` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredPenalties.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Không có bản ghi vi phạm nào trong bộ lọc này.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: REVIEWS MODERATION */}
      {activeTab === 'reviews' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Kiểm duyệt Đánh giá & Nhận xét Khách hàng
              </h2>
              <p className="text-xs text-slate-500">
                Quản trị viên có thể ẩn các đánh giá vi phạm chuẩn mực hoặc khôi phục lại hiển thị
                công khai.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'VISIBLE', 'HIDDEN_BY_ADMIN'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setReviewFilter(st)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    reviewFilter === st
                      ? 'bg-eco-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {REVIEW_FILTER_LABELS[st] || st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3">Khách hàng & Đơn hàng</th>
                  <th className="px-3 py-3">Cửa hàng & Sản phẩm</th>
                  <th className="px-3 py-3">Đánh giá & Nhận xét</th>
                  <th className="px-3 py-3">Trạng thái</th>
                  <th className="px-3 py-3 text-right">Kiểm duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReviews.map((rev) => {
                  const isVisible = rev.status === 'VISIBLE';
                  return (
                    <tr key={rev.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-extrabold text-slate-900">{rev.customer_name}</div>
                        <div className="text-[11px] text-slate-500">{rev.customer_email || ''}</div>
                        <div className="mt-1 font-mono text-[11px] font-bold text-slate-700">
                          {rev.order_code}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-bold text-slate-800">{rev.store_name}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{rev.product_name}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {formatDateTimeVN(rev.created_at)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-top max-w-sm">
                        <div className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-700">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          <span>{rev.rating}/5</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-700">
                          {rev.comment || (
                            <span className="italic text-slate-400">Không có nhận xét chữ</span>
                          )}
                        </p>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                            isVisible
                              ? 'border-eco-200 bg-eco-50 text-eco-800'
                              : 'border-slate-300 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isVisible ? 'Đang hiển thị' : 'Đã ẩn bởi Quản trị'}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-top text-right">
                        {isVisible ? (
                          <button
                            type="button"
                            disabled={busyId === `review-${rev.id}`}
                            onClick={() => requestReviewStatusConfirm(rev, 'HIDDEN_BY_ADMIN')}
                            className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-3 py-1.5 text-[11px] font-bold text-crimson-700 hover:bg-crimson-100 disabled:opacity-50"
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                            <span>Ẩn đánh giá</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === `review-${rev.id}`}
                            onClick={() => requestReviewStatusConfirm(rev, 'VISIBLE')}
                            className="inline-flex items-center gap-1 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-eco-800 disabled:opacity-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Hiện lại</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredReviews.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Không có đánh giá nào trong bộ lọc này.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: USER ACCOUNT MANAGEMENT */}
      {activeTab === 'users' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Quản lý Tài khoản Thành viên ({filteredUsers.length})
              </h2>
              <p className="text-xs text-slate-500">
                Tra cứu khách hàng, đối tác cửa hàng và thực hiện khóa / mở khóa tài khoản khi cần
                thiết.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Tìm tên, email hoặc SĐT..."
                  className="rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-eco-600 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['ALL', 'CUSTOMER', 'MERCHANT', 'ADMIN'].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setUserRoleFilter(r)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      userRoleFilter === r
                        ? 'bg-eco-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {r === 'ALL' ? 'Tất cả' : formatRoleLabel(r)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3">Thành viên</th>
                  <th className="px-3 py-3">Vai trò & Cửa hàng</th>
                  <th className="px-3 py-3">Hoạt động / Vi phạm 30 ngày</th>
                  <th className="px-3 py-3">Trạng thái</th>
                  <th className="px-3 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isAccountLocked = u.status === 'LOCKED';
                  const isAdminRole = u.role === 'ADMIN';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-extrabold text-slate-900">
                          #{u.id} · {u.full_name}
                        </div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                        <div className="text-[11px] text-slate-400">{u.phone}</div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <span className="inline-block rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {formatRoleLabel(u.role)}
                        </span>
                        {u.store_name && (
                          <div className="mt-1 text-[11px] font-semibold text-eco-800">
                            {u.store_name}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        {u.role === 'CUSTOMER' ? (
                          <>
                            <div className="font-semibold text-slate-700">
                              {u.completed_orders} đơn hoàn tất · {formatWeightKg(u.total_saved_kg)}
                            </div>
                            <div
                              className={`mt-0.5 text-[11px] font-bold ${
                                u.active_violations_30d >= 3
                                  ? 'text-crimson-600'
                                  : u.active_violations_30d > 0
                                    ? 'text-amber-700'
                                    : 'text-slate-400'
                              }`}
                            >
                              Vi phạm 30 ngày: {u.active_violations_30d}/3
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Tham gia: {formatDateTimeVN(u.created_at)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                            isAccountLocked
                              ? 'border-crimson-200 bg-crimson-50 text-crimson-700'
                              : u.is_penalty_active
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-eco-200 bg-eco-50 text-eco-800'
                          }`}
                        >
                          {isAccountLocked
                            ? 'Bị khóa tài khoản'
                            : u.is_penalty_active
                              ? 'Tạm hạn chế đặt giữ'
                              : 'Đang hoạt động'}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-top text-right">
                        {isAdminRole ? (
                          <span className="text-[11px] text-slate-400">Quản trị hệ thống</span>
                        ) : isAccountLocked ? (
                          <button
                            type="button"
                            disabled={busyId === `user-${u.id}`}
                            onClick={() => requestUserStatusConfirm(u, 'ACTIVE')}
                            className="inline-flex items-center gap-1 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-eco-800 disabled:opacity-50"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            <span>Mở khóa</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === `user-${u.id}`}
                            onClick={() => requestUserStatusConfirm(u, 'LOCKED')}
                            className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-3 py-1.5 text-[11px] font-bold text-crimson-700 hover:bg-crimson-100 disabled:opacity-50"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            <span>Khóa tài khoản</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Không tìm thấy tài khoản nào phù hợp.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Store Approval / Category Delete Confirmation Modal */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-confirm-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div
              className={`flex items-center justify-between px-6 py-4 text-white ${
                confirmAction.isDestructive ? 'bg-crimson-600' : 'bg-eco-700'
              }`}
            >
              <h4 id="admin-confirm-modal-title" className="text-base font-extrabold">
                {confirmAction.title}
              </h4>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                aria-label="Đóng"
                className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs leading-relaxed text-slate-700">{confirmAction.description}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={busyId === confirmAction.key}
                  onClick={handleExecuteConfirmAction}
                  className={`rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50 ${
                    confirmAction.isDestructive
                      ? 'bg-crimson-600 hover:bg-crimson-700'
                      : 'bg-eco-700 hover:bg-eco-800'
                  }`}
                >
                  {busyId === confirmAction.key ? 'Đang xử lý...' : confirmAction.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Waive Penalty Modal */}
      {waivingPenalty && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="waive-penalty-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-eco-700 px-6 py-4 text-white">
              <div className="flex items-center gap-2">
                <Unlock className="h-5 w-5" />
                <div>
                  <h4 id="waive-penalty-modal-title" className="text-base font-extrabold">
                    Xác nhận Miễn giảm phạt
                  </h4>
                  <p className="text-xs text-emerald-100">
                    Vi phạm #{waivingPenalty.id} ·{' '}
                    {waivingPenalty.customer_name || waivingPenalty.full_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaivingPenalty(null)}
                aria-label="Đóng"
                className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmWaive} className="p-6 space-y-4">
              <p className="rounded-2xl border border-eco-200 bg-eco-50 p-3.5 text-xs text-eco-900 leading-relaxed">
                Sau khi duyệt miễn giảm, hệ thống sẽ tự động tính lại số vi phạm đang hiệu lực trong
                30 ngày gần nhất. Nếu còn <strong>dưới 3 vi phạm</strong>, tài khoản khách hàng sẽ
                được mở khóa ngay lập tức.
              </p>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="admin-waived-reason"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Căn cứ miễn giảm phạt
                  </label>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {waivedReason.length}/255
                  </span>
                </div>
                <textarea
                  id="admin-waived-reason"
                  rows={3}
                  required
                  minLength={3}
                  maxLength={255}
                  value={waivedReason}
                  onChange={(e) => setWaivedReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs focus:border-eco-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setWaivingPenalty(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submittingWaive}
                  className="rounded-xl bg-eco-700 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
                >
                  {submittingWaive ? 'Đang xử lý...' : 'Xác nhận Miễn giảm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
