import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { Crosshair, MapPin } from 'lucide-react';
import { formatDistance } from '../../utils/format';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getZoomForRadius(radiusKm) {
  if (radiusKm <= 1) return 15;
  if (radiusKm <= 3) return 14;
  if (radiusKm <= 5) return 13;
  return 12;
}

export default function QuyNhonRescueMap({
  center,
  radiusKm = 5,
  products = [],
  fallbackStores = [],
  selectedStoreId = null,
  onSelectStore,
  onSelectFallbackStore,
  onRelocate,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const userLayerRef = useRef(null);
  const storesLayerRef = useRef(null);
  const onRelocateRef = useRef(onRelocate);
  const onSelectStoreRef = useRef(onSelectStore);
  const onSelectFallbackStoreRef = useRef(onSelectFallbackStore);

  useEffect(() => {
    onRelocateRef.current = onRelocate;
  }, [onRelocate]);

  useEffect(() => {
    onSelectStoreRef.current = onSelectStore;
  }, [onSelectStore]);

  useEffect(() => {
    onSelectFallbackStoreRef.current = onSelectFallbackStore;
  }, [onSelectFallbackStore]);

  // Group products by store to render one rich marker per partner store
  const storePins = useMemo(() => {
    const map = new Map();
    products.forEach((item) => {
      if (!item?.store_id) return;
      const lat = Number(item.store_latitude);
      const lng = Number(item.store_longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const existing = map.get(item.store_id);
      const isFree = Boolean(
        item.livePricing?.is_free_rescue ??
        (item.is_free_rescue || Number(item.effective_price) === 0)
      );
      const liveTier = item.livePricing?.rescue_tier ?? item.rescue_tier;
      const isUrgent =
        !isFree &&
        (liveTier === 'URGENT_MARKDOWN' ||
          liveTier === 'LAST_CHANCE' ||
          Number(item.livePricing?.extra_markdown_percent ?? item.extra_markdown_percent) > 0);

      if (!existing) {
        map.set(item.store_id, {
          store_id: item.store_id,
          store_name: item.store_name,
          store_address: item.store_address,
          lat,
          lng,
          distance_km: item.distance_km,
          itemCount: 1,
          freeCount: isFree ? 1 : 0,
          urgentCount: isUrgent ? 1 : 0,
          isFallback: false,
        });
      } else {
        existing.itemCount += 1;
        if (isFree) existing.freeCount += 1;
        if (isUrgent) existing.urgentCount += 1;
      }
    });

    if (map.size === 0 && Array.isArray(fallbackStores) && fallbackStores.length > 0) {
      fallbackStores.forEach((s) => {
        const lat = Number(s.latitude ?? s.store_latitude);
        const lng = Number(s.longitude ?? s.store_longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        map.set(s.store_id || s.id, {
          store_id: s.store_id || s.id,
          store_name: s.store_name || s.name,
          store_address: s.address || s.store_address || '',
          lat,
          lng,
          distance_km: s.distance_km,
          itemCount: Number(s.active_items ?? 0),
          freeCount: 0,
          urgentCount: 0,
          isFallback: true,
        });
      });
    }

    return Array.from(map.values());
  }, [products, fallbackStores]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return undefined;

    const initialLat = Number(center?.lat) || 13.759;
    const initialLng = Number(center?.lng) || 109.2185;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLng],
      zoom: getZoomForRadius(radiusKm),
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: false,
    });

    L.control.attribution({ prefix: false }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    userLayerRef.current = L.layerGroup().addTo(map);
    storesLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e) => {
      if (typeof onRelocateRef.current === 'function') {
        onRelocateRef.current({
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6)),
        });
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      userLayerRef.current = null;
      storesLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update user marker, search radius circle, and camera center
  useEffect(() => {
    const map = mapRef.current;
    const userLayer = userLayerRef.current;
    if (!map || !userLayer) return;

    const lat = Number(center?.lat) || 13.759;
    const lng = Number(center?.lng) || 109.2185;

    userLayer.clearLayers();

    // Search radius circle
    L.circle([lat, lng], {
      radius: Number(radiusKm) * 1000,
      color: '#1b5e20',
      weight: 1.5,
      dashArray: '6 6',
      fillColor: '#4caf50',
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(userLayer);

    // User location pin (custom HTML divIcon — never breaks in Vite)
    const userIcon = L.divIcon({
      className: '',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      html: `
        <div class="rescue-user-pin" title="${escapeHtml(center?.label || 'Vị trí của bạn')}">
          <span class="rescue-user-pin-pulse"></span>
          <span class="rescue-user-pin-dot"></span>
        </div>
      `,
    });

    L.marker([lat, lng], { icon: userIcon, zIndexOffset: 500 })
      .bindTooltip(escapeHtml(center?.label || 'Vị trí tìm kiếm của bạn'), {
        direction: 'top',
        offset: [0, -12],
      })
      .addTo(userLayer);

    map.setView([lat, lng], getZoomForRadius(radiusKm), { animate: true, duration: 0.45 });
  }, [center?.lat, center?.lng, center?.label, radiusKm]);

  // Render partner store pins
  useEffect(() => {
    const storesLayer = storesLayerRef.current;
    if (!storesLayer) return;

    storesLayer.clearLayers();

    storePins.forEach((store) => {
      const isSelected = Number(selectedStoreId) === Number(store.store_id);
      const hasFree = store.freeCount > 0;
      const hasUrgent = store.urgentCount > 0;

      const bgGradient = store.isFallback
        ? 'linear-gradient(135deg, #475569, #334155)'
        : hasFree
          ? 'linear-gradient(135deg, #059669, #0d9488)'
          : hasUrgent
            ? 'linear-gradient(135deg, #ea580c, #d97706)'
            : 'linear-gradient(135deg, #1b5e20, #2e7d32)';

      const pillText = store.isFallback
        ? `${store.itemCount} món`
        : hasFree
          ? `0đ · ${store.itemCount}`
          : `${store.itemCount} món`;

      const ringStyle = isSelected
        ? 'box-shadow: 0 0 0 4px rgba(251, 191, 36, 0.75), 0 8px 18px rgba(15, 23, 42, 0.35); transform: scale(1.08);'
        : 'box-shadow: 0 6px 14px rgba(15, 23, 42, 0.28);';

      const storeIcon = L.divIcon({
        className: '',
        iconSize: [86, 36],
        iconAnchor: [43, 36],
        popupAnchor: [0, -34],
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
            <div style="background:${bgGradient};color:#fff;padding:4px 10px;border-radius:9999px;border:2px solid #fff;font-size:11px;font-weight:800;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;${ringStyle}">
              <span>${escapeHtml(pillText)}</span>
            </div>
            <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #ffffff;margin-top:-1px;"></div>
          </div>
        `,
      });

      const mapsDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${store.lat},${store.lng}`;
      const distanceText =
        store.distance_km !== null && store.distance_km !== undefined
          ? formatDistance(store.distance_km)
          : '';

      const badgesHtml = [
        hasFree
          ? `<span style="background:#d1fae5;color:#065f46;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;">Có ${store.freeCount} suất 0đ</span>`
          : '',
        hasUrgent
          ? `<span style="background:#ffedd5;color:#9a3412;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;">Giảm sâu cận giờ</span>`
          : '',
      ]
        .filter(Boolean)
        .join(' ');

      const actionLabel = store.isFallback
        ? 'Chuyển tâm bản đồ tới đây'
        : isSelected
          ? 'Bỏ lọc cửa hàng này'
          : 'Lọc món tại quán này';

      const popupHtml = `
        <div style="padding:12px 14px;min-width:235px;max-width:270px;">
          <div style="font-size:13px;font-weight:800;color:#0f172a;line-height:1.35;padding-right:16px;">
            ${escapeHtml(store.store_name)}
          </div>
          ${
            store.store_address
              ? `<div style="margin-top:4px;font-size:11px;color:#475569;line-height:1.4;">${escapeHtml(store.store_address)}</div>`
              : ''
          }
          <div style="margin-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11px;color:#334155;">
            ${
              distanceText
                ? `<span style="background:#f1f5f9;padding:2px 8px;border-radius:9999px;font-weight:700;">Cách ${escapeHtml(distanceText)}</span>`
                : ''
            }
            <span style="background:#e8f5e9;color:#1b5e20;padding:2px 8px;border-radius:9999px;font-weight:700;">
              ${store.itemCount} món đang cứu
            </span>
          </div>
          ${badgesHtml ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:5px;">${badgesHtml}</div>` : ''}
          <div style="margin-top:10px;display:flex;gap:6px;">
            <button
              type="button"
              data-rescue-store-action="${store.store_id}"
              style="flex:1;background:#1b5e20;color:#fff;border:none;border-radius:10px;padding:7px 10px;font-size:11px;font-weight:700;cursor:pointer;"
            >
              ${escapeHtml(actionLabel)}
            </button>
            <a
              href="${mapsDirectionsUrl}"
              target="_blank"
              rel="noreferrer"
              style="background:#f1f5f9;color:#0f172a;text-decoration:none;border-radius:10px;padding:7px 10px;font-size:11px;font-weight:700;white-space:nowrap;"
            >
              Chỉ đường
            </a>
          </div>
        </div>
      `;

      const marker = L.marker([store.lat, store.lng], {
        icon: storeIcon,
        zIndexOffset: isSelected ? 400 : hasFree ? 300 : 200,
      }).addTo(storesLayer);

      marker.bindPopup(popupHtml, { closeButton: true, maxWidth: 280 });

      marker.on('popupopen', (evt) => {
        const popupEl = evt.popup.getElement();
        if (!popupEl) return;
        const btn = popupEl.querySelector(`[data-rescue-store-action="${store.store_id}"]`);
        if (btn) {
          btn.addEventListener('click', () => {
            if (store.isFallback) {
              if (typeof onSelectFallbackStoreRef.current === 'function') {
                onSelectFallbackStoreRef.current(store);
              } else if (typeof onRelocateRef.current === 'function') {
                onRelocateRef.current({ lat: store.lat, lng: store.lng, label: store.store_name });
              }
            } else if (typeof onSelectStoreRef.current === 'function') {
              onSelectStoreRef.current(isSelected ? null : store.store_id);
            }
            marker.closePopup();
          });
        }
      });
    });
  }, [storePins, selectedStoreId]);

  const isFallbackMode = storePins.length > 0 && storePins.every((s) => s.isFallback);

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-bold text-slate-800">
          <MapPin className="h-4 w-4 shrink-0 text-eco-700" />
          <span>Bản đồ điểm giải cứu TP. Quy Nhơn</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              isFallbackMode ? 'bg-slate-200 text-slate-700' : 'bg-eco-100 text-eco-800'
            }`}
          >
            {isFallbackMode
              ? `${storePins.length} cửa hàng gợi ý gần nhất`
              : `${storePins.length} điểm đối tác`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
            Có suất 0đ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-urgent-600" />
            Giảm sâu cận giờ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-eco-700" />
            Món đang mở cứu
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
            Gợi ý gần nhất
          </span>
        </div>
      </div>

      <div className="relative">
        <div ref={mapContainerRef} className="h-[300px] w-full sm:h-[340px]" />

        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] hidden items-center gap-1.5 rounded-xl bg-slate-900/80 px-3 py-1.5 text-[11px] font-medium text-white shadow-md backdrop-blur-sm sm:inline-flex">
          <Crosshair className="h-3.5 w-3.5 text-emerald-300" />
          <span>Nhấp vào bất kỳ điểm nào trên bản đồ để đổi vị trí tìm kiếm</span>
        </div>
      </div>
    </div>
  );
}
