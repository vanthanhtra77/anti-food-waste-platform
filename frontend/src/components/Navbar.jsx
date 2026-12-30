import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Clock,
  Leaf,
  Lock,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  ShoppingBag,
  Store,
  Ticket,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useServerClock } from '../hooks/useServerClock';
import ProfileModal from './ProfileModal';
import { formatRoleLabel } from '../utils/format';

export default function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { nowMs } = useServerClock();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);

  const serverDate = new Date(nowMs);
  const clockStr = [
    String(serverDate.getHours()).padStart(2, '0'),
    String(serverDate.getMinutes()).padStart(2, '0'),
    String(serverDate.getSeconds()).padStart(2, '0'),
  ].join(':');

  const handleLogout = async () => {
    await logout();
    toast.info('Bạn đã đăng xuất khỏi hệ thống.');
    setMobileOpen(false);
    navigate('/login');
  };

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
      isActive
        ? 'bg-white text-eco-800 shadow-sm'
        : 'text-emerald-50 hover:bg-white/10 hover:text-white'
    }`;

  const roleText = formatRoleLabel(user?.role);

  return (
    <header className="sticky top-0 z-40 border-b border-eco-800/40 bg-gradient-to-r from-eco-800 via-eco-700 to-eco-600 text-white shadow-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        {/* Brand */}
        <Link to="/" className="group flex shrink-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15 shadow-inner transition-transform group-hover:scale-105">
            <Leaf className="h-5 w-5 text-emerald-200" />
          </div>
          <div className="whitespace-nowrap">
            <div className="flex items-center gap-2">
              <span className="text-base font-extrabold tracking-tight text-white">EcoRescue</span>
              <span className="hidden rounded-full border border-emerald-300/30 bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold tracking-wide text-emerald-100 sm:inline-block">
                TP. Quy Nhơn
              </span>
            </div>
            <p className="text-[11px] text-emerald-100/80">
              Giải cứu thực phẩm cận hạn · Chia sẻ cộng đồng
            </p>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-1.5 md:flex">
          <NavLink to="/" end className={navLinkClass}>
            <ShoppingBag className="h-4 w-4" />
            <span>Khám phá món</span>
          </NavLink>

          {user?.role === 'CUSTOMER' && (
            <NavLink to="/orders" className={navLinkClass}>
              <Ticket className="h-4 w-4" />
              <span>Đơn hàng & Tác động</span>
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-900">
                {user.active_pending_orders ?? 0}/2
              </span>
            </NavLink>
          )}

          {user?.role === 'MERCHANT' && (
            <NavLink to="/merchant" className={navLinkClass}>
              <Store className="h-4 w-4" />
              <span>Quản lý Cửa hàng</span>
            </NavLink>
          )}

          {user?.role === 'ADMIN' && (
            <NavLink to="/admin" className={navLinkClass}>
              <ShieldCheck className="h-4 w-4" />
              <span>Quản trị hệ thống</span>
            </NavLink>
          )}
        </nav>

        {/* Right section: System Clock + Auth */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Synchronized System Clock */}
          <div
            title="Giờ hệ thống đồng bộ chính xác"
            className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-black/20 px-3 py-1.5 text-xs xl:flex"
          >
            <Clock className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span className="text-emerald-100/80">Giờ hệ thống:</span>
            <span className="tabular-nums font-mono font-bold text-amber-300">{clockStr}</span>
          </div>

          {isAuthenticated ? (
            <div className="hidden items-center gap-2 md:flex">
              {user.role === 'CUSTOMER' && user.is_locked && (
                <span
                  title="Tài khoản đang tạm hạn chế quyền đặt giữ"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-crimson-300 bg-crimson-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm"
                >
                  <Lock className="h-3 w-3 shrink-0" />
                  Tạm hạn chế đặt giữ
                </span>
              )}

              <button
                type="button"
                onClick={() => setShowProfileModal(true)}
                title="Quản lý thông tin tài khoản & đổi mật khẩu"
                className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-left transition hover:bg-white/20"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-bold text-white">
                  <User className="h-3.5 w-3.5" />
                </div>
                <div className="max-w-[130px] leading-tight">
                  <div className="truncate text-xs font-bold text-white">{user.full_name}</div>
                  <div className="truncate text-[10px] font-medium text-emerald-200">
                    {roleText}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span>Đăng xuất</span>
              </button>
            </div>
          ) : (
            <div className="hidden items-center gap-2 md:flex">
              <Link
                to="/login"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-4 py-2 text-xs font-bold text-eco-800 shadow-sm transition hover:bg-emerald-50"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span>Đăng nhập</span>
              </Link>
              <Link
                to="/register"
                className="shrink-0 whitespace-nowrap rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Đăng ký
              </Link>
            </div>
          )}

          {/* Mobile Hamburger */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex items-center justify-center rounded-xl border border-white/20 bg-white/10 p-2 text-white md:hidden"
            aria-label="Mở menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-white/15 bg-eco-800 px-4 py-3 md:hidden">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between rounded-xl bg-black/20 px-3 py-2 text-xs">
              <span className="text-emerald-100">Giờ hệ thống:</span>
              <span className="tabular-nums font-mono font-bold text-amber-300">{clockStr}</span>
            </div>

            <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
              <ShoppingBag className="h-4 w-4" />
              <span>Khám phá món</span>
            </NavLink>

            {user?.role === 'CUSTOMER' && (
              <NavLink to="/orders" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <Ticket className="h-4 w-4" />
                <span>Đơn hàng & Tác động ({user.active_pending_orders ?? 0}/2)</span>
              </NavLink>
            )}

            {user?.role === 'MERCHANT' && (
              <NavLink to="/merchant" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <Store className="h-4 w-4" />
                <span>Quản lý Cửa hàng</span>
              </NavLink>
            )}

            {user?.role === 'ADMIN' && (
              <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
                <ShieldCheck className="h-4 w-4" />
                <span>Quản trị hệ thống</span>
              </NavLink>
            )}

            <div className="mt-1 border-t border-white/15 pt-2">
              {isAuthenticated ? (
                <div className="space-y-2">
                  {user.role === 'CUSTOMER' && user.is_locked && (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-crimson-300 bg-crimson-600 px-3 py-1 text-[11px] font-bold text-white shadow-sm">
                      <Lock className="h-3 w-3 shrink-0" />
                      <span>Tài khoản đang tạm hạn chế đặt giữ</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        setShowProfileModal(true);
                      }}
                      className="min-w-0 text-left text-xs hover:underline"
                    >
                      <div className="truncate font-bold text-white">{user.full_name}</div>
                      <div className="truncate text-emerald-200">
                        {user.email} · {roleText} (Sửa hồ sơ)
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Đăng xuất
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl bg-white py-2 text-center text-xs font-bold text-eco-800"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-xl border border-white/25 py-2 text-center text-xs font-semibold text-white"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {showProfileModal && <ProfileModal onClose={() => setShowProfileModal(false)} />}
    </header>
  );
}
