import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Leaf,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const SAMPLE_ACCOUNTS = [
  {
    key: 'customer',
    roleLabel: 'Khách hàng',
    name: 'Văn Thanh Trà',
    email: 'customer.tra@gmail.com',
    password: 'Password@123',
    badge: 'Đặt giữ & Vé QR',
    badgeClass: 'bg-eco-50 text-eco-800 border-eco-200',
    icon: User,
    iconBg: 'bg-eco-100 text-eco-700',
  },
  {
    key: 'restricted',
    roleLabel: 'Khách hàng đang hạn chế',
    name: 'Đặng Anh Tuấn (tạm hạn chế)',
    email: 'customer.tuan@gmail.com',
    password: 'Password@123',
    badge: 'Tạm hạn chế 7 ngày',
    badgeClass: 'bg-crimson-50 text-crimson-700 border-crimson-200',
    icon: ShieldAlert,
    iconBg: 'bg-crimson-100 text-crimson-600',
  },
  {
    key: 'merchant',
    roleLabel: 'Đối tác cửa hàng',
    name: 'Tous Les Jours — Nguyễn Tất Thành',
    email: 'owner.touslesjours@gmail.com',
    password: 'Password@123',
    badge: 'Quét QR bàn giao',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    icon: Store,
    iconBg: 'bg-amber-100 text-amber-700',
  },
  {
    key: 'admin',
    roleLabel: 'Quản trị viên',
    name: 'Nguyễn Văn Quản Trị',
    email: 'admin@antifoodwaste.vn',
    password: 'Password@123',
    badge: 'Quản trị & duyệt quán',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    icon: ShieldCheck,
    iconBg: 'bg-indigo-100 text-indigo-700',
  },
];

export default function AuthPage({ mode = 'login' }) {
  const isRegister = mode === 'register';
  const navigate = useNavigate();
  const { user, isAuthenticated, loading, login, register } = useAuth();
  const toast = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showSampleAccounts, setShowSampleAccounts] = useState(false);

  useEffect(() => {
    setEmail('');
    setPassword('');
    setFullName('');
    setPhone('');
    setShowSampleAccounts(false);
  }, [isRegister]);

  const redirectByRole = (loggedUser) => {
    if (loggedUser?.role === 'MERCHANT') return navigate('/merchant');
    if (loggedUser?.role === 'ADMIN') return navigate('/admin');
    return navigate('/');
  };

  if (!loading && isAuthenticated && user) {
    const targetPath =
      user.role === 'MERCHANT' ? '/merchant' : user.role === 'ADMIN' ? '/admin' : '/';
    return <Navigate to={targetPath} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();

    if (isRegister) {
      if (trimmedName.length < 2) {
        toast.warning('Vui lòng nhập họ và tên hợp lệ (tối thiểu 2 ký tự).');
        return;
      }
      if (!/^(\+?84|0)[0-9]{8,10}$/.test(trimmedPhone)) {
        toast.warning('Số điện thoại không hợp lệ (bắt đầu bằng 0 hoặc +84, gồm 9–11 chữ số).');
        return;
      }
    }

    setSubmitting(true);
    try {
      let profile;
      if (isRegister) {
        profile = await register({
          email: trimmedEmail,
          password,
          full_name: trimmedName,
          phone: trimmedPhone,
        });
        toast.success(
          `Chào mừng ${profile?.full_name || 'bạn'} tham gia giải cứu thực phẩm tại TP. Quy Nhơn!`
        );
      } else {
        profile = await login({ email: trimmedEmail, password });
        toast.success(`Chào mừng ${profile?.full_name || 'bạn'} quay trở lại!`);
      }
      redirectByRole(profile);
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickFill = async (acc, autoLogin = false) => {
    setEmail(acc.email);
    setPassword(acc.password);
    if (!autoLogin) {
      toast.info(`Đã điền sẵn thông tin ${acc.roleLabel}. Nhấn "Đăng nhập ngay" để tiếp tục.`);
      return;
    }
    setSubmitting(true);
    try {
      const profile = await login({ email: acc.email, password: acc.password });
      toast.success(`Đăng nhập thành công: ${acc.name}`);
      redirectByRole(profile);
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-65px)] bg-gradient-to-br from-eco-50 via-white to-emerald-50/70 px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-6xl items-start gap-8 lg:grid-cols-12">
        {/* Left Branding & Collapsible Sample Accounts Panel */}
        <div className="space-y-6 lg:col-span-6">
          <div className="rounded-3xl bg-gradient-to-br from-eco-800 via-eco-700 to-teal-700 p-7 text-white shadow-xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/15 px-3 py-1 text-xs font-bold text-emerald-100">
              <Leaf className="h-3.5 w-3.5" />
              <span>EcoRescue · TP. Quy Nhơn</span>
            </div>
            <h1 className="mt-4 text-2xl font-black tracking-tight sm:text-3xl">
              Giải cứu thực phẩm cận hạn — Tiết kiệm mỗi ngày cùng Quy Nhơn Xanh
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-emerald-100/90">
              Kết nối người tiêu dùng với các tiệm bánh, siêu thị và cửa hàng thực phẩm uy tín quanh
              TP. Quy Nhơn. Đặt giữ món ngon giảm sâu hoặc nhận suất 0đ cộng đồng, xuất trình vé QR
              nhận nhanh tại quầy.
            </p>

            <div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/15 pt-5 text-center">
              <div className="rounded-2xl bg-white/10 p-3">
                <div className="text-base font-black text-amber-300">Giảm 50–80%</div>
                <div className="mt-0.5 text-[11px] text-emerald-100">&amp; Suất 0đ cuối ca</div>
              </div>
              <div className="rounded-2xl bg-white/10 p-3">
                <div className="text-base font-black text-amber-300">Vé QR nhanh</div>
                <div className="mt-0.5 text-[11px] text-emerald-100">Nhận gọn tại quầy</div>
              </div>
              <div className="rounded-2xl bg-white/10 p-3">
                <div className="text-base font-black text-amber-300">2.5 kg CO₂e</div>
                <div className="mt-0.5 text-[11px] text-emerald-100">Giảm thải / 1kg cứu</div>
              </div>
            </div>
          </div>

          {/* Neat Collapsible Quick Sample Accounts */}
          {!isRegister && (
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setShowSampleAccounts((v) => !v)}
                className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left transition hover:bg-slate-50"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-urgent-600">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900">
                      Trải nghiệm nhanh với tài khoản mẫu Quy Nhơn
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Dùng thử nhanh vai trò Khách hàng, Đối tác cửa hàng hoặc Quản trị viên
                    </p>
                  </div>
                </div>
                {showSampleAccounts ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                )}
              </button>

              {showSampleAccounts && (
                <div className="border-t border-slate-100 px-6 pb-6 pt-4 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Chọn tài khoản mẫu để điền sẵn hoặc vào thẳng ứng dụng:</span>
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                      MK: Password@123
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {SAMPLE_ACCOUNTS.map((acc) => {
                      const Icon = acc.icon;
                      const isSelected = email === acc.email;
                      return (
                        <div
                          key={acc.key}
                          className={`rounded-2xl border p-3.5 transition-all ${
                            isSelected
                              ? 'border-eco-500 bg-eco-50/40 ring-2 ring-eco-500/20'
                              : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${acc.iconBg}`}
                            >
                              <Icon className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-slate-900">
                                {acc.roleLabel}
                              </div>
                              <div className="truncate text-[11px] text-slate-500">{acc.name}</div>
                            </div>
                          </div>
                          <div className="mt-2 truncate font-mono text-[11px] text-slate-600">
                            {acc.email}
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-2">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${acc.badgeClass}`}
                            >
                              {acc.badge}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleQuickFill(acc, false)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                Điền sẵn
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleQuickFill(acc, true)}
                                className="rounded-lg bg-eco-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-eco-800 disabled:opacity-50"
                              >
                                Vào ngay
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Form Card */}
        <div className="lg:col-span-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-lg sm:p-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-5">
              <div>
                <h2 className="text-xl font-black text-slate-900">
                  {isRegister ? 'Tạo tài khoản Khách hàng' : 'Đăng nhập EcoRescue'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {isRegister
                    ? 'Đăng ký miễn phí để bắt đầu giải cứu món ăn ngon quanh TP. Quy Nhơn.'
                    : 'Đăng nhập để đặt giữ món ngon, nhận vé QR và theo dõi lượng thực phẩm đã cứu.'}
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-eco-50 text-eco-700">
                <Lock className="h-5 w-5" />
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {isRegister && (
                <>
                  <div>
                    <label
                      htmlFor="auth-full-name"
                      className="mb-1.5 block text-xs font-bold text-slate-700"
                    >
                      Họ và tên
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="auth-full-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={100}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Nguyễn Văn A"
                        className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-eco-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-eco-500/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="auth-phone"
                      className="mb-1.5 block text-xs font-bold text-slate-700"
                    >
                      Số điện thoại liên hệ nhận hàng
                    </label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="auth-phone"
                        type="tel"
                        required
                        minLength={9}
                        maxLength={15}
                        pattern="^(\+?84|0)[0-9]{8,10}$"
                        title="Số điện thoại hợp lệ bắt đầu bằng 0 hoặc +84 (9–11 chữ số)"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0909123456"
                        className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-eco-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-eco-500/20"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="customer.tra@gmail.com"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-eco-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-eco-500/20"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-eco-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-eco-500/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-eco-700 py-3 text-sm font-bold text-white shadow-md shadow-eco-700/20 transition hover:bg-eco-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>
                  {submitting
                    ? 'Đang xử lý...'
                    : isRegister
                      ? 'Đăng ký tài khoản'
                      : 'Đăng nhập ngay'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-5 text-xs text-slate-600">
              {isRegister ? (
                <p>
                  Đã có tài khoản?{' '}
                  <Link to="/login" className="font-bold text-eco-700 hover:underline">
                    Đăng nhập tại đây
                  </Link>
                </p>
              ) : (
                <p>
                  Chưa có tài khoản?{' '}
                  <Link to="/register" className="font-bold text-eco-700 hover:underline">
                    Đăng ký khách hàng mới
                  </Link>
                </p>
              )}
              <Link
                to="/"
                className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-eco-700"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Xem món không cần đăng nhập</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
