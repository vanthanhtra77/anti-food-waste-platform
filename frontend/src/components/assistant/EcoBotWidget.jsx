import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  Gift,
  Leaf,
  MapPin,
  MessageCircle,
  QrCode,
  RotateCcw,
  Send,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  X,
  XCircle,
} from 'lucide-react';
import { assistantApi, merchantApi, ordersApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ReservationModal from '../customer/ReservationModal';
import QrTicketModal from '../customer/QrTicketModal';
import CancelOrderModal from '../customer/CancelOrderModal';
import {
  formatCurrency,
  formatDateTimeVN,
  formatDistance,
  formatRoleLabel,
  getProductImage,
  handleFoodImageError,
} from '../../utils/format';

const DEFAULT_QUY_NHON_CONTEXT = {
  lat: 13.759,
  lng: 109.2185,
  radius: 5,
  location_label: 'ĐH Quy Nhơn · An Dương Vương',
};

const EMPTY_FILTERS = {
  excluded_allergens: [],
  max_budget: null,
  wants_free: false,
  store_query: null,
  landmark: null,
};

function readSyncedMapLocation() {
  try {
    const raw = sessionStorage.getItem('ecorescue_map_location_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Number.isFinite(Number(parsed?.lat)) && Number.isFinite(Number(parsed?.lng))) {
        return {
          lat: Number(parsed.lat),
          lng: Number(parsed.lng),
          radius: Number(parsed.radius) || 5,
          location_label: parsed.location_label || DEFAULT_QUY_NHON_CONTEXT.location_label,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_QUY_NHON_CONTEXT;
}

function toSessionFilterPayload(filters) {
  if (!filters) return null;
  const allergenKeys = Array.isArray(filters.excluded_allergens)
    ? filters.excluded_allergens.map((a) => (typeof a === 'string' ? a : a?.key)).filter(Boolean)
    : [];
  const hasAny =
    allergenKeys.length > 0 ||
    (filters.max_budget !== null && Number(filters.max_budget) > 0) ||
    Boolean(filters.wants_free) ||
    Boolean(filters.store_query) ||
    Boolean(filters.landmark);
  if (!hasAny) return null;
  return {
    excluded_allergens: allergenKeys,
    max_budget: filters.max_budget,
    wants_free: Boolean(filters.wants_free),
    store_query: filters.store_query || null,
    landmark: filters.landmark || null,
  };
}

/**
 * Safe lightweight Markdown inline formatter (**bold**, *italic*, `code`) rendered strictly as React elements.
 */
function renderFormattedLine(line, lineIdx) {
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  const parts = String(line || '').split(tokenRegex);
  return (
    <Fragment key={lineIdx}>
      {parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={idx} className="font-extrabold text-slate-900">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return (
            <code
              key={idx}
              className="rounded bg-eco-100/80 px-1 py-0.5 font-mono text-[11px] font-bold text-eco-900"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return (
            <em key={idx} className="italic">
              {part.slice(1, -1)}
            </em>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      })}
    </Fragment>
  );
}

function FormattedMessageText({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1 text-xs leading-relaxed">
      {lines.map((line, idx) => {
        if (!line.trim()) {
          return <div key={idx} className="h-1" />;
        }
        return <p key={idx}>{renderFormattedLine(line, idx)}</p>;
      })}
    </div>
  );
}

export default function EcoBotWidget() {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const storageKey = `ecorescue_ecobot_v2_${user?.id || 'guest'}`;

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [quickReplies, setQuickReplies] = useState([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [lastEngine, setLastEngine] = useState(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [bootstrappedForKey, setBootstrappedForKey] = useState(null);

  // Synced map location & transparent multi-turn session filters
  const [mapLocation, setMapLocation] = useState(readSyncedMapLocation);
  const [activeFilters, setActiveFilters] = useState(EMPTY_FILTERS);

  // Direct quick-action modals & Merchant 1-click 0đ state
  const [reservingProduct, setReservingProduct] = useState(null);
  const [activeTicket, setActiveTicket] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(null);
  const [loadingTicketId, setLoadingTicketId] = useState(null);
  const [confirmingFreeId, setConfirmingFreeId] = useState(null);
  const [convertingFreeId, setConvertingFreeId] = useState(null);
  const [convertedFreeIds, setConvertedFreeIds] = useState(() => new Set());

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  // Listen for Quy Nhon map location & radius updates from DiscoveryPage
  useEffect(() => {
    const handleLocationChanged = (e) => {
      const detail = e?.detail;
      if (detail && Number.isFinite(Number(detail.lat)) && Number.isFinite(Number(detail.lng))) {
        setMapLocation({
          lat: Number(detail.lat),
          lng: Number(detail.lng),
          radius: Number(detail.radius) || 5,
          location_label: detail.location_label || DEFAULT_QUY_NHON_CONTEXT.location_label,
        });
      }
    };
    window.addEventListener('ecorescue:location-changed', handleLocationChanged);
    return () => window.removeEventListener('ecorescue:location-changed', handleLocationChanged);
  }, []);

  const loadGreeting = useCallback(async () => {
    try {
      const res = await assistantApi.getSuggestions();
      setAiEnabled(Boolean(res?.ai_enabled));
      setQuickReplies(res?.quick_replies || []);
      const welcomeMsg = {
        id: `bot-welcome-${Date.now()}`,
        role: 'assistant',
        text:
          res?.greeting ||
          'Xin chào! Mình là **EcoBot** 🌿 — trợ lý giải cứu thực phẩm tại **TP. Quy Nhơn**. Bạn cần tìm suất `0đ` hay bữa tối tiết kiệm hôm nay?',
        recommended_products: [],
      };
      setMessages([welcomeMsg]);
      return welcomeMsg;
    } catch {
      const fallbackMsg = {
        id: `bot-welcome-${Date.now()}`,
        role: 'assistant',
        text: 'Xin chào! Mình là **EcoBot** 🌿 — trợ lý giải cứu thực phẩm tại **TP. Quy Nhơn**. Hãy hỏi mình về suất `0đ`, món dưới 30k hoặc lọc dị ứng nhé!',
        recommended_products: [],
      };
      setMessages([fallbackMsg]);
      setQuickReplies([
        'Tìm suất 0đ cộng đồng gần ĐH Quy Nhơn',
        'Gợi ý bữa tối dưới 30k',
        'Món không dị ứng sữa và trứng',
      ]);
      return fallbackMsg;
    }
  }, []);

  // Restore per-user session conversation & filters when user/storageKey changes
  useEffect(() => {
    setBootstrappedForKey(null);
    setConfirmingFreeId(null);
    setConvertedFreeIds(new Set());
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.messages) && parsed.messages.length > 0) {
          setMessages(parsed.messages);
          setQuickReplies(Array.isArray(parsed.quickReplies) ? parsed.quickReplies : []);
          setLastEngine(parsed.lastEngine || null);
          setActiveFilters(parsed.activeFilters || EMPTY_FILTERS);
          setBootstrappedForKey(storageKey);
          return;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    setMessages([]);
    setQuickReplies([]);
    setLastEngine(null);
    setActiveFilters(EMPTY_FILTERS);
  }, [storageKey]);

  // Fetch initial welcome greeting the first time the drawer opens for this user session
  useEffect(() => {
    if (!open || bootstrappedForKey === storageKey) return;
    setBootstrappedForKey(storageKey);
    loadGreeting();
  }, [open, bootstrappedForKey, storageKey, loadGreeting]);

  // Persist lightweight conversation & active filters in sessionStorage
  useEffect(() => {
    if (messages.length === 0) return;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          messages: messages.slice(-14),
          quickReplies,
          lastEngine,
          activeFilters,
        })
      );
    } catch {
      // Ignore quota errors
    }
  }, [messages, quickReplies, lastEngine, activeFilters, storageKey]);

  // Auto-scroll to bottom on new message
  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, sending, open]);

  // Close drawer with Escape when no inner modal is open
  useEffect(() => {
    if (!open || reservingProduct || activeTicket || cancellingOrder) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, reservingProduct, activeTicket, cancellingOrder]);

  const handleResetChat = async () => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    setLastEngine(null);
    setActiveFilters(EMPTY_FILTERS);
    setConfirmingFreeId(null);
    await loadGreeting();
  };

  const handleRemoveFilter = (kind, key = null) => {
    setActiveFilters((prev) => {
      const next = { ...prev };
      if (kind === 'allergen') {
        next.excluded_allergens = (prev.excluded_allergens || []).filter((a) => a.key !== key);
      } else if (kind === 'budget') {
        next.max_budget = null;
      } else if (kind === 'free') {
        next.wants_free = false;
      } else if (kind === 'store') {
        next.store_query = null;
      } else if (kind === 'landmark') {
        next.landmark = null;
      }
      return next;
    });
  };

  const handleSendMessage = async (textOverride = null) => {
    const messageText = String(textOverride !== null ? textOverride : input).trim();
    if (!messageText || sending) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: messageText,
    };
    const historyPayload = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === null) {
      setInput('');
    }
    setSending(true);

    try {
      const res = await assistantApi.chat({
        message: messageText,
        history: historyPayload,
        context: mapLocation,
        session_filters: toSessionFilterPayload(activeFilters),
      });
      setLastEngine(res.engine || 'local_grounded');
      if (res.engine === 'gemini') setAiEnabled(true);
      if (res.quick_replies?.length > 0) {
        setQuickReplies(res.quick_replies);
      }
      if (res.active_filters) {
        setActiveFilters(res.active_filters);
      }

      const botMsg = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        engine: res.engine,
        customer_is_locked: Boolean(res.customer_is_locked),
        recommended_products: res.recommended_products || [],
        customer_pending_orders: res.customer_pending_orders || [],
        merchant_urgent_products: res.merchant_urgent_products || [],
        admin_actions: res.admin_actions || [],
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      toast.error(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-err-${Date.now()}`,
          role: 'assistant',
          text: 'Xin lỗi, EcoBot tạm thời không thể kết nối máy chủ lúc này. Bạn thử gửi lại sau vài giây nhé!',
          recommended_products: [],
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  const handleReserveFromChat = (product) => {
    if (!isAuthenticated) {
      toast.info('Vui lòng đăng nhập tài khoản Khách hàng để đặt giữ suất ăn.');
      setOpen(false);
      navigate('/login');
      return;
    }
    if (user?.role !== 'CUSTOMER') {
      toast.warning(
        `Bạn đang đăng nhập với vai trò ${formatRoleLabel(user.role)}. Vui lòng sử dụng tài khoản Khách hàng để đặt giữ suất ăn.`
      );
      return;
    }
    setReservingProduct(product);
  };

  const handleOpenOrderTicket = async (order) => {
    if (!order?.id || loadingTicketId) return;
    setLoadingTicketId(order.id);
    try {
      const ticket = await ordersApi.getOrderTicket(order.id);
      setActiveTicket(ticket);
    } catch (err) {
      toast.error(err);
    } finally {
      setLoadingTicketId(null);
    }
  };

  const handleConvertMerchantProductFree = async (product) => {
    if (!product?.id || convertingFreeId) return;
    setConvertingFreeId(product.id);
    try {
      await merchantApi.convertProductToFree(product.id);
      setConvertedFreeIds((prev) => new Set([...prev, product.id]));
      setConfirmingFreeId(null);
      toast.success(`Đã chuyển "${product.name}" sang Giải cứu 0đ Cộng đồng!`);
      window.dispatchEvent(new CustomEvent('ecorescue:merchant-changed'));
    } catch (err) {
      toast.error(err);
    } finally {
      setConvertingFreeId(null);
    }
  };

  const handleAdminQuickNav = (tabId) => {
    navigate(`/admin?tab=${encodeURIComponent(tabId)}`);
    window.dispatchEvent(new CustomEvent('ecorescue:admin-tab', { detail: { tab: tabId } }));
    setOpen(false);
  };

  const notifyOrderChanged = () => {
    window.dispatchEvent(new CustomEvent('ecorescue:order-changed'));
  };

  const showGeminiBadge = lastEngine ? lastEngine === 'gemini' : aiEnabled;
  const activeLocationLabel = activeFilters.landmark?.label || mapLocation.location_label;
  const hasFilterPills =
    (activeFilters.excluded_allergens?.length || 0) > 0 ||
    (activeFilters.max_budget !== null && Number(activeFilters.max_budget) > 0) ||
    Boolean(activeFilters.wants_free) ||
    Boolean(activeFilters.store_query) ||
    Boolean(activeFilters.landmark);

  const isCustomerOrGuest = !user?.role || user.role === 'CUSTOMER';

  return (
    <>
      {/* Floating Chat Panel */}
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="EcoBot — Trợ lý Giải cứu Thực phẩm TP. Quy Nhơn"
          className="fixed bottom-20 right-3 z-40 flex max-h-[min(78vh,610px)] w-[calc(100vw-1.5rem)] max-w-[408px] flex-col overflow-hidden rounded-3xl border border-eco-200 bg-white shadow-2xl sm:right-5 sm:w-[calc(100vw-2.5rem)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-eco-800 via-eco-700 to-teal-700 px-4 py-3.5 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/15">
                <Bot className="h-5 w-5 text-emerald-100" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="truncate text-sm font-black tracking-tight">EcoBot · Quy Nhơn</h3>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/30 bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold text-emerald-100">
                    <Sparkles className="h-2.5 w-2.5" />
                    {showGeminiBadge ? 'Gemini AI' : 'Dữ liệu thực'}
                  </span>
                </div>
                <p className="truncate text-[11px] text-emerald-100/85">
                  {user?.role === 'ADMIN'
                    ? 'Trợ lý điều hành & giám sát toàn TP. Quy Nhơn'
                    : user?.role === 'MERCHANT'
                      ? 'Trợ lý vận hành quầy, ATVSTP & chuyển 0đ 1 chạm'
                      : 'Tư vấn giải cứu, lọc dị ứng & đặt giữ 1 chạm'}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleResetChat}
                title="Làm mới hội thoại & xóa bộ lọc"
                aria-label="Làm mới hội thoại"
                className="rounded-xl bg-white/10 p-1.5 text-emerald-100 transition hover:bg-white/20 hover:text-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Đóng trợ lý"
                aria-label="Đóng trợ lý"
                className="rounded-xl bg-white/10 p-1.5 text-emerald-100 transition hover:bg-white/20 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Synced Context & Active Multi-Turn Filter Pills Bar */}
          {isCustomerOrGuest && (
            <div className="border-b border-slate-100 bg-eco-50/50 px-3.5 py-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                <span className="inline-flex min-w-0 items-center gap-1 font-semibold text-eco-900">
                  <MapPin className="h-3 w-3 shrink-0 text-eco-600" />
                  <span className="truncate">
                    Quanh: {activeLocationLabel} · {mapLocation.radius}km
                  </span>
                </span>
                {hasFilterPills && (
                  <button
                    type="button"
                    onClick={() => setActiveFilters(EMPTY_FILTERS)}
                    className="shrink-0 text-[10px] font-bold text-eco-700 underline hover:text-eco-900"
                  >
                    Xóa lọc
                  </button>
                )}
              </div>

              {hasFilterPills && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {(activeFilters.excluded_allergens || []).map((a) => (
                    <span
                      key={a.key}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900"
                    >
                      <ShieldAlert className="h-2.5 w-2.5 text-urgent-600" />
                      <span>Tránh: {a.label}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFilter('allergen', a.key)}
                        aria-label={`Bỏ lọc dị ứng ${a.label}`}
                        className="rounded-full p-0.5 hover:bg-amber-200/70"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}

                  {activeFilters.wants_free && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-300 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                      <Gift className="h-2.5 w-2.5" />
                      <span>Suất 0đ</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFilter('free')}
                        aria-label="Bỏ lọc 0đ"
                        className="rounded-full p-0.5 hover:bg-teal-200/70"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}

                  {activeFilters.max_budget !== null && Number(activeFilters.max_budget) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-eco-300 bg-white px-2 py-0.5 text-[10px] font-bold text-eco-800">
                      <span>≤ {formatCurrency(activeFilters.max_budget)}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFilter('budget')}
                        aria-label="Bỏ lọc ngân sách"
                        className="rounded-full p-0.5 hover:bg-eco-100"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}

                  {activeFilters.store_query && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                      <Store className="h-2.5 w-2.5" />
                      <span>{activeFilters.store_query.label}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFilter('store')}
                        aria-label="Bỏ lọc cửa hàng"
                        className="rounded-full p-0.5 hover:bg-sky-200/70"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}

                  {activeFilters.landmark && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      <MapPin className="h-2.5 w-2.5 text-eco-600" />
                      <span className="max-w-[140px] truncate">{activeFilters.landmark.label}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFilter('landmark')}
                        aria-label="Quay lại vị trí bản đồ"
                        className="rounded-full p-0.5 hover:bg-slate-200/70"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Messages Stream */}
          <div className="flex-1 space-y-3.5 overflow-y-auto bg-slate-50/80 p-4">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                      isUser
                        ? 'rounded-br-sm bg-eco-700 text-white'
                        : 'rounded-bl-sm border border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {isUser ? (
                      <p className="text-xs font-medium leading-relaxed">{msg.text}</p>
                    ) : (
                      <FormattedMessageText text={msg.text} />
                    )}
                  </div>

                  {/* 1. Customer Grounded Product Cards */}
                  {!isUser &&
                    Array.isArray(msg.recommended_products) &&
                    msg.recommended_products.length > 0 && (
                      <div className="w-full max-w-[94%] space-y-2">
                        {msg.recommended_products.map((prod) => {
                          const isFree = Boolean(
                            prod.is_free_rescue || Number(prod.effective_price) === 0
                          );
                          return (
                            <div
                              key={`${msg.id}-${prod.id}`}
                              className={`flex gap-2.5 rounded-2xl border bg-white p-2.5 shadow-sm transition hover:shadow-md ${
                                isFree ? 'border-teal-300' : 'border-slate-200'
                              }`}
                            >
                              <img
                                src={getProductImage(prod)}
                                alt={prod.name}
                                onError={handleFoodImageError}
                                className="h-16 w-16 shrink-0 rounded-xl object-cover"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="line-clamp-1 text-xs font-extrabold text-slate-900">
                                  {prod.name}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                  <span className="inline-flex items-center gap-0.5 truncate font-semibold text-slate-600">
                                    <Store className="h-3 w-3 shrink-0 text-eco-600" />
                                    <span className="max-w-[140px] truncate">
                                      {prod.store_name}
                                    </span>
                                  </span>
                                  {prod.distance_km !== null && prod.distance_km !== undefined && (
                                    <span className="inline-flex items-center gap-0.5 font-bold text-eco-700">
                                      <MapPin className="h-2.5 w-2.5" />
                                      {formatDistance(prod.distance_km)}
                                    </span>
                                  )}
                                </div>

                                {prod.allergen_info && prod.allergen_info !== 'Không có' && (
                                  <div className="inline-flex items-center gap-1 text-[10px] text-amber-800">
                                    <AlertCircle className="h-2.5 w-2.5 shrink-0 text-urgent-600" />
                                    <span className="max-w-[190px] truncate">
                                      Dị ứng: {prod.allergen_info}
                                    </span>
                                  </div>
                                )}

                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                  <div className="flex items-baseline gap-1">
                                    {isFree ? (
                                      <span className="inline-flex items-center gap-0.5 text-xs font-black text-teal-700">
                                        <Gift className="h-3 w-3" />
                                        0đ
                                      </span>
                                    ) : (
                                      <span className="text-xs font-black text-eco-700">
                                        {formatCurrency(prod.effective_price)}
                                      </span>
                                    )}
                                    <span className="text-[10px] text-slate-400 line-through">
                                      {formatCurrency(prod.original_price)}
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={
                                      Number(prod.available_stock) <= 0 || msg.customer_is_locked
                                    }
                                    onClick={() => handleReserveFromChat(prod)}
                                    className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-45 ${
                                      isFree
                                        ? 'bg-teal-600 hover:bg-teal-700'
                                        : 'bg-eco-700 hover:bg-eco-800'
                                    }`}
                                  >
                                    <ShoppingBag className="h-3 w-3" />
                                    <span>
                                      {msg.customer_is_locked
                                        ? 'Đang hạn chế'
                                        : isFree
                                          ? 'Nhận 0đ'
                                          : 'Đặt giữ ngay'}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                  {/* 2. Customer Actionable Pending Order Cards (QR Ticket & Cancel) */}
                  {!isUser &&
                    Array.isArray(msg.customer_pending_orders) &&
                    msg.customer_pending_orders.length > 0 && (
                      <div className="w-full max-w-[94%] space-y-2">
                        {msg.customer_pending_orders.map((ord) => (
                          <div
                            key={`${msg.id}-ord-${ord.id}`}
                            className="space-y-2 rounded-2xl border border-eco-200 bg-white p-3 shadow-sm"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[11px] font-black text-eco-800">
                                  {ord.order_code} · {ord.quantity}× {ord.product_name}
                                </div>
                                <div className="truncate text-[10px] text-slate-500">
                                  {ord.store_name}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-full bg-eco-50 px-2 py-0.5 text-[10px] font-extrabold text-eco-800">
                                {ord.is_free_rescue ? '0đ' : formatCurrency(ord.total_amount)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 text-[10px] text-slate-600">
                              <Clock className="h-3 w-3 shrink-0 text-eco-600" />
                              <span>Hạn nhận: {formatDateTimeVN(ord.expires_at)}</span>
                            </div>
                            <div className="flex items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                disabled={loadingTicketId === ord.id}
                                onClick={() => handleOpenOrderTicket(ord)}
                                className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-eco-700 px-2.5 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-eco-800 disabled:opacity-50"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                <span>
                                  {loadingTicketId === ord.id ? 'Đang tải...' : 'Xem vé QR'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancellingOrder(ord)}
                                className="inline-flex items-center justify-center gap-1 rounded-xl border border-crimson-200 bg-crimson-50 px-2.5 py-1.5 text-[11px] font-bold text-crimson-700 transition hover:bg-crimson-100"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>Hủy đơn</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                  {/* 3. Merchant Actionable Urgent Batch Cards (1-Click Convert 0đ) */}
                  {!isUser &&
                    Array.isArray(msg.merchant_urgent_products) &&
                    msg.merchant_urgent_products.length > 0 && (
                      <div className="w-full max-w-[94%] space-y-2">
                        {msg.merchant_urgent_products.map((batch) => {
                          const isAlreadyFree =
                            batch.is_free_rescue || convertedFreeIds.has(batch.id);
                          const isConfirming = confirmingFreeId === batch.id;
                          return (
                            <div
                              key={`${msg.id}-batch-${batch.id}`}
                              className="space-y-1.5 rounded-2xl border border-amber-200 bg-white p-3 shadow-sm"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-extrabold text-slate-900">
                                    {batch.name}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    Còn {batch.available_stock} suất · HSD{' '}
                                    {formatDateTimeVN(batch.expiry_time)}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                    isAlreadyFree
                                      ? 'bg-teal-50 text-teal-700'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {isAlreadyFree ? '0đ' : formatCurrency(batch.effective_price)}
                                </span>
                              </div>

                              {isAlreadyFree ? (
                                <div className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Đang mở Giải cứu 0đ Cộng đồng</span>
                                </div>
                              ) : isConfirming ? (
                                <div className="flex items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    disabled={convertingFreeId === batch.id}
                                    onClick={() => handleConvertMerchantProductFree(batch)}
                                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-teal-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-teal-700 disabled:opacity-50"
                                  >
                                    <Gift className="h-3.5 w-3.5" />
                                    <span>
                                      {convertingFreeId === batch.id
                                        ? 'Đang chuyển...'
                                        : 'Xác nhận chuyển 0đ'}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmingFreeId(null)}
                                    className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                                  >
                                    Hủy
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmingFreeId(batch.id)}
                                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-[11px] font-extrabold text-teal-800 transition hover:bg-teal-100"
                                >
                                  <Gift className="h-3.5 w-3.5" />
                                  <span>Chuyển 0đ Cộng đồng ngay</span>
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                  {/* 4. Admin Quick Navigation Actions */}
                  {!isUser && Array.isArray(msg.admin_actions) && msg.admin_actions.length > 0 && (
                    <div className="flex w-full max-w-[94%] flex-wrap gap-1.5">
                      {msg.admin_actions.map((act) => (
                        <button
                          key={`${msg.id}-adm-${act.id}`}
                          type="button"
                          onClick={() => handleAdminQuickNav(act.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-eco-200 bg-white px-3 py-1.5 text-[11px] font-extrabold text-eco-800 shadow-sm transition hover:bg-eco-50"
                        >
                          <span>{act.label}</span>
                          {act.count !== null && act.count !== undefined && (
                            <span className="rounded-full bg-eco-700 px-1.5 py-0.5 text-[10px] font-black text-white">
                              {act.count}
                            </span>
                          )}
                          <ArrowRight className="h-3 w-3 text-eco-600" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-500 shadow-sm">
                  <Leaf className="h-3.5 w-3.5 animate-spin text-eco-600" />
                  <span>EcoBot đang tra cứu dữ liệu thời gian thực...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Context-aware Quick Reply Chips */}
          {quickReplies.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2">
              {quickReplies.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sending}
                  onClick={() => handleSendMessage(chip)}
                  className="shrink-0 rounded-full border border-eco-200 bg-eco-50/70 px-2.5 py-1 text-[11px] font-bold text-eco-800 transition hover:bg-eco-100 disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
          >
            <input
              ref={inputRef}
              type="text"
              maxLength={500}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                user?.role === 'ADMIN'
                  ? 'Hỏi cửa hàng chờ duyệt, tài khoản hạn chế...'
                  : user?.role === 'MERCHANT'
                    ? 'Hỏi lô sắp hết hạn, thu hồi ATVSTP, quét QR...'
                    : 'Hỏi suất 0đ, món dưới 30k, lọc dị ứng...'
              }
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-eco-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Gửi tin nhắn"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-eco-700 text-white shadow-sm transition hover:bg-eco-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Thu gọn trợ lý EcoBot' : 'Mở trợ lý giải cứu EcoBot'}
        className="fixed bottom-4 right-3 z-40 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-eco-700 to-teal-600 px-3.5 py-2.5 text-xs font-extrabold text-white shadow-xl shadow-eco-900/25 ring-2 ring-white transition hover:scale-[1.03] hover:from-eco-800 hover:to-teal-700 sm:bottom-5 sm:right-5 sm:gap-2 sm:px-4 sm:py-3"
      >
        {open ? (
          <>
            <X className="h-4 w-4" />
            <span>Đóng EcoBot</span>
          </>
        ) : (
          <>
            <MessageCircle className="h-4 w-4" />
            <span>Hỏi EcoBot</span>
            <span className="rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-slate-900">
              AI
            </span>
          </>
        )}
      </button>

      {/* Quick Reserve Modal triggered directly from EcoBot product cards */}
      {reservingProduct && (
        <ReservationModal
          product={reservingProduct}
          onClose={() => setReservingProduct(null)}
          onReserved={(result) => {
            setReservingProduct(null);
            setActiveTicket(result);
            notifyOrderChanged();
          }}
        />
      )}

      {activeTicket && (
        <QrTicketModal
          ticket={activeTicket}
          onClose={() => setActiveTicket(null)}
          onRequestCancel={(order) => {
            setActiveTicket(null);
            setCancellingOrder(order);
          }}
        />
      )}

      {cancellingOrder && (
        <CancelOrderModal
          order={cancellingOrder}
          onClose={() => setCancellingOrder(null)}
          onCancelled={() => {
            setCancellingOrder(null);
            notifyOrderChanged();
          }}
        />
      )}
    </>
  );
}
