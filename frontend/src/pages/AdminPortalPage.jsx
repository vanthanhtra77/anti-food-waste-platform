import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FolderKanban,
  Leaf,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  Unlock,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { adminApi } from '../api/endpoints';
import { useToast } from '../context/ToastContext';
import {
  formatCurrency,
  formatDateTimeVN,
  formatWeightKg,
  STORE_APPROVAL_META,
} from '../utils/format';

const ADMIN_TABS = [
  { id: 'stores', label: 'Kiểm duyệt Cửa hàng', Icon: Store },
  { id: 'categories', label: 'Quản lý Danh mục', Icon: FolderKanban },
  { id: 'penalties', label: 'Chế tài & Miễn phạt (BR-06)', Icon: ShieldAlert },
];

export default function AdminPortalPage() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('stores');
  const [loading, setLoading] = useState(true);

  const [dashboard, setDashboard] = useState(null);
  const [stores, setStores] = useState([]);
  const [categories, setCategories] = useState([]);
  const [penalties, setPenalties] = useState([]);

  const [storeFilter, setStoreFilter] = useState('ALL');
  const [penaltyFilter, setPenaltyFilter] = useState('ALL');

  // Category Form State
  const [catForm, setCatForm] = useState({ id: null, name: '', description: '', is_active: true });
  const [savingCat, setSavingCat] = useState(false);

  // Waive Penalty Modal State
  const [waivingPenalty, setWaivingPenalty] = useState(null);
  const [waivedReason, setWaivedReason] = useState(
    'Khách hàng cung cấp bằng chứng sự cố bất khả kháng (mưa bão / cửa hàng đóng sớm)'
  );
  const [submittingWaive, setSubmittingWaive] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, storesRes, catsRes, penRes] = await Promise.all([
        adminApi.getDashboard(),
        adminApi.getStores(),
        adminApi.getCategories(),
        adminApi.getPenalties(),
      ]);
      setDashboard(dashRes);
      setStores(storesRes || []);
      setCategories(catsRes || []);
      setPenalties(penRes || []);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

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

  const handleStoreStatus = async (store, nextStatus) => {
    try {
      await adminApi.updateStoreApproval(store.id, nextStatus);
      toast.success(`Đã cập nhật cửa hàng "${store.store_name}" sang trạng thái ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      toast.error(err);
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!catForm.name.trim()) return;
    setSavingCat(true);
    try {
      if (catForm.id) {
        await adminApi.updateCategory(catForm.id, {
          name: catForm.name.trim(),
          description: catForm.description.trim() || null,
          is_active: catForm.is_active,
        });
        toast.success(`Đã cập nhật danh mục "${catForm.name}".`);
      } else {
        await adminApi.createCategory({
          name: catForm.name.trim(),
          description: catForm.description.trim() || null,
          is_active: true,
        });
        toast.success(`Đã thêm danh mục "${catForm.name}".`);
      }
      setCatForm({ id: null, name: '', description: '', is_active: true });
      await loadAll();
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (cat) => {
    try {
      await adminApi.deleteCategory(cat.id);
      toast.success(`Đã xóa / vô hiệu hóa danh mục "${cat.name}".`);
      await loadAll();
    } catch (err) {
      toast.error(err);
    }
  };

  const handleConfirmWaive = async (e) => {
    e.preventDefault();
    if (!waivingPenalty) return;
    setSubmittingWaive(true);
    try {
      const res = await adminApi.waivePenalty(waivingPenalty.id, waivedReason.trim());
      if (res?.user_unlocked) {
        toast.success(
          `Đã miễn giảm lỗi #${waivingPenalty.id}! Số lỗi còn lại trong 30 ngày: ${res.remaining_active_violations_30d}/3 — Đã MỞ KHÓA tài khoản khách hàng ngay lập tức!`,
          'Mở khóa tài khoản thành công'
        );
      } else {
        toast.success(
          `Đã miễn giảm lỗi #${waivingPenalty.id}. Số lỗi ACTIVE còn lại: ${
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
                Admin Operations & Governance Portal
              </h1>
              <p className="text-xs text-emerald-100/80">
                Giám sát tác động môi trường toàn nền tảng, kiểm duyệt hồ sơ ATVSTP & xử lý khiếu
                nại BR-06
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
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Thực phẩm giải cứu</span>
              <Leaf className="h-4 w-4 text-emerald-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {formatWeightKg(totalSavedKg)}
            </div>
            <div className="text-[11px] text-emerald-200/80">
              {(totalSavedKg * 2.5).toFixed(2)} kg CO₂e
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>COD thu hồi</span>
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
            <div className="text-[11px] text-amber-300 font-bold">
              {pendingStoresCount} chờ duyệt
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Người dùng</span>
              <Users className="h-4 w-4 text-indigo-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums">{totalUsers}</div>
            <div className="text-[11px] text-emerald-200/80">Customer / Merchant / Admin</div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
            <div className="flex items-center justify-between text-xs text-emerald-100">
              <span>Lỗi phạt ACTIVE</span>
              <Lock className="h-4 w-4 text-rose-300" />
            </div>
            <div className="mt-2 text-2xl font-black tabular-nums text-rose-300">
              {dashboard?.active_penalties_count ?? activePenaltiesCount}
            </div>
            <div className="text-[11px] text-rose-200">{lockedCustomers} khách đang bị khóa</div>
          </div>
        </div>

        {/* Top Rescuing Stores Strip */}
        {topStores.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-4 py-2.5 text-xs">
            <span className="font-bold text-amber-300">Top cửa hàng giải cứu:</span>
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
                Kiểm duyệt Hồ sơ Cửa hàng Đối tác
              </h2>
              <p className="text-xs text-slate-500">
                Chỉ cửa hàng có trạng thái <code>APPROVED</code> mới được hiển thị trên bản đồ tìm
                kiếm khách hàng.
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
            <table className="w-full min-w-[840px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3">Cửa hàng & Địa chỉ</th>
                  <th className="px-3 py-3">Chủ sở hữu</th>
                  <th className="px-3 py-3">Giấy phép & Giờ bán</th>
                  <th className="px-3 py-3">Trạng thái</th>
                  <th className="px-3 py-3 text-right">Hành động duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStores.map((s) => {
                  const meta =
                    STORE_APPROVAL_META[s.approval_status] || STORE_APPROVAL_META.PENDING_APPROVAL;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-extrabold text-slate-900">
                          #{s.id} · {s.store_name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{s.address}</div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-bold text-slate-800">
                          {s.owner_name || s.owner_full_name || 'Chủ quán'}
                        </div>
                        <div className="text-[11px] text-slate-500">{s.owner_email || '—'}</div>
                        <div className="text-[11px] text-slate-500">{s.owner_phone || ''}</div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        {s.license_url ? (
                          <a
                            href={s.license_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-eco-700 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Hồ sơ ATVSTP</span>
                          </a>
                        ) : (
                          <span className="text-slate-400">Chưa có</span>
                        )}
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Cut-off: {s.cut_off_minutes} phút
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
                              onClick={() => handleStoreStatus(s, 'APPROVED')}
                              className="inline-flex items-center gap-1 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-eco-800"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Phê duyệt</span>
                            </button>
                          )}
                          {s.approval_status === 'PENDING_APPROVAL' && (
                            <button
                              type="button"
                              onClick={() => handleStoreStatus(s, 'REJECTED')}
                              className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-3 py-1.5 text-[11px] font-bold text-crimson-700 hover:bg-crimson-100"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Từ chối</span>
                            </button>
                          )}
                          {s.approval_status === 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() => handleStoreStatus(s, 'SUSPENDED')}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                            >
                              <span>Tạm đình chỉ</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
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
                <label className="mb-1 block text-xs font-bold text-slate-700">Tên danh mục</label>
                <input
                  type="text"
                  required
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  placeholder="VD: Thực phẩm chay & Hữu cơ"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-eco-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Mô tả</label>
                <textarea
                  rows={3}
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
                  <span>Đang kích hoạt (is_active)</span>
                </label>
              )}

              <button
                type="submit"
                disabled={savingCat}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-eco-700 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-eco-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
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
                          {cat.is_active ? 'ACTIVE' : 'DISABLED'}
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
                        onClick={() => handleDeleteCategory(cat)}
                        className="inline-flex items-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-2.5 py-1.5 text-xs font-bold text-crimson-700 hover:bg-crimson-100"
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
                Nhật ký Chế tài No-Show / Hủy muộn & Miễn giảm phạt (BR-06)
              </h2>
              <p className="text-xs text-slate-500">
                Khi Admin bấm <strong>Miễn giảm phạt (Waive)</strong> và số lỗi ACTIVE trong 30 ngày
                của khách giảm xuống &lt; 3, hệ thống tự động gỡ khóa tài khoản ngay lập tức.
              </p>
            </div>

            <div className="flex gap-1.5">
              {['ALL', 'ACTIVE', 'WAIVED'].map((st) => (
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
                  {st === 'ALL' ? 'Tất cả' : st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3">Khách hàng</th>
                  <th className="px-3 py-3">Đơn hàng & Loại lỗi</th>
                  <th className="px-3 py-3">Thời điểm ghi nhận</th>
                  <th className="px-3 py-3">Trạng thái phạt</th>
                  <th className="px-3 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPenalties.map((p) => {
                  const isActive = p.status === 'ACTIVE';
                  const customerLocked =
                    p.penalty_until && new Date(p.penalty_until).getTime() > Date.now();

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-extrabold text-slate-900">
                          {p.customer_name || p.full_name || `User #${p.customer_id}`}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {p.customer_email || p.email}
                        </div>
                        {customerLocked && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-crimson-100 px-2 py-0.5 text-[10px] font-bold text-crimson-700">
                            <Lock className="h-2.5 w-2.5" />
                            Đang khóa đến {formatDateTimeVN(p.penalty_until)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-mono font-bold text-slate-800">
                          {p.order_code || `Order #${p.order_id}`}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                            p.violation_type === 'NO_SHOW'
                              ? 'bg-crimson-50 text-crimson-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {p.violation_type}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-top text-slate-600">
                        {formatDateTimeVN(p.created_at)}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
                            isActive
                              ? 'border-crimson-200 bg-crimson-50 text-crimson-700'
                              : 'border-eco-200 bg-eco-50 text-eco-800'
                          }`}
                        >
                          {p.status}
                        </span>
                        {p.waived_reason && (
                          <p className="mt-1 max-w-xs text-[11px] italic text-slate-500">
                            Miễn phạt: {p.waived_reason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top text-right">
                        {isActive ? (
                          <button
                            type="button"
                            onClick={() => setWaivingPenalty(p)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm hover:bg-eco-800"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            <span>Miễn giảm phạt (Waive)</span>
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-eco-700">
                            Đã xử lý {p.waived_at ? `· ${formatDateTimeVN(p.waived_at)}` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Waive Penalty Modal */}
      {waivingPenalty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-eco-700 px-6 py-4 text-white">
              <div className="flex items-center gap-2">
                <Unlock className="h-5 w-5" />
                <div>
                  <h4 className="text-base font-extrabold">Miễn giảm phạt (Waive Penalty)</h4>
                  <p className="text-xs text-emerald-100">
                    Lỗi #{waivingPenalty.id} ·{' '}
                    {waivingPenalty.customer_name || waivingPenalty.full_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaivingPenalty(null)}
                className="rounded-xl bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmWaive} className="p-6 space-y-4">
              <p className="rounded-2xl border border-eco-200 bg-eco-50 p-3.5 text-xs text-eco-900 leading-relaxed">
                Sau khi chuyển bản ghi sang <code>WAIVED</code>, hệ thống tự động đếm lại số lỗi{' '}
                <code>ACTIVE</code> trong 30 ngày gần nhất. Nếu còn <strong>&lt; 3 lỗi</strong>, tài
                khoản khách hàng sẽ được mở khóa (<code>penalty_until = NULL</code>) ngay lập tức.
              </p>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">
                  Căn cứ miễn giảm phạt (waived_reason)
                </label>
                <textarea
                  rows={3}
                  required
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
                  {submittingWaive ? 'Đang xử lý...' : 'Xác nhận Miễn phạt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
