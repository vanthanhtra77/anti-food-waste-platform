import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import Navbar from './components/Navbar';
import EcoBotWidget from './components/assistant/EcoBotWidget';
import AuthPage from './pages/AuthPage';
import DiscoveryPage from './pages/DiscoveryPage';
import MyOrdersPage from './pages/MyOrdersPage';
import MerchantPosPage from './pages/MerchantPosPage';
import AdminPortalPage from './pages/AdminPortalPage';

function RoleGuard({ allowedRoles, children }) {
  const { user, loading, isAuthenticated } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-eco-200 border-t-eco-700" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    if (user.role === 'MERCHANT') return <Navigate to="/merchant" replace />;
    if (user.role === 'ADMIN') return <Navigate to="/admin" replace />;
    return <Navigate to="/" replace />;
  }

  return children;
}

function AppRoutes() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<DiscoveryPage />} />
          <Route path="/login" element={<AuthPage key="login" mode="login" />} />
          <Route path="/register" element={<AuthPage key="register" mode="register" />} />
          <Route
            path="/orders"
            element={
              <RoleGuard allowedRoles={['CUSTOMER']}>
                <MyOrdersPage />
              </RoleGuard>
            }
          />
          <Route
            path="/merchant"
            element={
              <RoleGuard allowedRoles={['MERCHANT']}>
                <MerchantPosPage />
              </RoleGuard>
            }
          />
          <Route
            path="/admin"
            element={
              <RoleGuard allowedRoles={['ADMIN']}>
                <AdminPortalPage />
              </RoleGuard>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="mt-10 border-t border-slate-200 bg-white py-5 pb-20 text-center text-xs text-slate-500 sm:pb-5">
        <p>
          <strong>EcoRescue · TP. Quy Nhơn</strong> — Nền tảng bán và giải cứu thực phẩm cận hạn ·
          Chung tay giảm lãng phí thực phẩm mỗi ngày
        </p>
      </footer>
      <EcoBotWidget />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
