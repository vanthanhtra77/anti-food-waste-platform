import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ImageUp,
  QrCode,
  RefreshCw,
  SwitchCamera,
  TriangleAlert,
} from 'lucide-react';

async function loadHtml5Qrcode() {
  return import('html5-qrcode');
}

function mapCameraErrorMessage(err) {
  const raw = String(err?.message || err || '').toLowerCase();
  if (raw.includes('notallowederror') || raw.includes('permission')) {
    return 'Bạn chưa cấp quyền truy cập Camera cho trình duyệt. Hãy bật quyền Camera trên thanh địa chỉ hoặc dùng chức năng quét từ ảnh / dán mã bên dưới.';
  }
  if (
    raw.includes('notfounderror') ||
    raw.includes('no camera') ||
    raw.includes('requested device')
  ) {
    return 'Thiết bị hiện không tìm thấy Camera khả dụng. Bạn có thể chọn "Quét từ ảnh QR" hoặc dán mã vé trực tiếp ở bên dưới.';
  }
  if (raw.includes('notreadableerror') || raw.includes('in use')) {
    return 'Camera đang được sử dụng bởi một ứng dụng khác. Vui lòng đóng ứng dụng đó và thử bật lại.';
  }
  if (raw.includes('secure context') || raw.includes('https')) {
    return 'Trình duyệt yêu cầu kết nối HTTPS hoặc localhost để mở Camera. Hãy dùng chức năng "Quét từ ảnh QR" hoặc dán mã đối soát.';
  }
  return 'Không thể khởi động Camera lúc này. Bạn có thể dùng "Quét từ ảnh QR" hoặc dán mã đối soát bên dưới.';
}

export default function QrCameraScanner({ onDecoded, disabled = false }) {
  const rawId = useId();
  const readerElementId = `ecorescue-qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fileInputRef = useRef(null);
  const scannerRef = useRef(null);
  const mountedRef = useRef(true);
  const handlingDecodeRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scanningFile, setScanningFile] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [activeCameraIdx, setActiveCameraIdx] = useState(0);
  const [cameraError, setCameraError] = useState('');

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) {
      if (mountedRef.current) setCameraActive(false);
      return;
    }
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // Best-effort camera teardown
    }
    try {
      instance.clear();
    } catch {
      // Ignore clear errors if DOM already unmounted
    }
    scannerRef.current = null;
    if (mountedRef.current) {
      setCameraActive(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        Promise.resolve()
          .then(() => (instance.isScanning ? instance.stop() : null))
          .catch(() => {})
          .finally(() => {
            try {
              instance.clear();
            } catch {
              // Ignore teardown errors on unmount
            }
          });
      }
    };
  }, []);

  const startCameraWithTarget = useCallback(
    async (cameraList, targetIdx) => {
      if (disabled) return;
      setCameraError('');
      setStarting(true);
      handlingDecodeRef.current = false;

      try {
        if (!navigator?.mediaDevices?.getUserMedia) {
          throw new Error('secure context or mediaDevices unavailable');
        }

        await stopCamera();
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await loadHtml5Qrcode();

        let availableCameras = cameraList;
        if (!Array.isArray(availableCameras) || availableCameras.length === 0) {
          try {
            availableCameras = await Html5Qrcode.getCameras();
          } catch {
            availableCameras = [];
          }
          if (mountedRef.current) {
            setCameras(availableCameras);
          }
        }

        const safeIdx = availableCameras.length > 0 ? targetIdx % availableCameras.length : 0;

        // Prefer rear/environment camera on mobile devices when starting fresh
        let cameraConfig;
        if (availableCameras.length > 0) {
          cameraConfig = availableCameras[safeIdx].id;
        } else {
          cameraConfig = { facingMode: 'environment' };
        }

        const instance = new Html5Qrcode(readerElementId, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        scannerRef.current = instance;

        await instance.start(
          cameraConfig,
          {
            fps: 10,
            qrbox: { width: 210, height: 210 },
            aspectRatio: 1.333,
          },
          (decodedText) => {
            if (handlingDecodeRef.current || !decodedText) return;
            const trimmed = String(decodedText).trim();
            if (!trimmed) return;
            handlingDecodeRef.current = true;
            stopCamera().finally(() => {
              if (mountedRef.current && typeof onDecoded === 'function') {
                onDecoded(trimmed);
              }
            });
          },
          () => {
            // Ignore per-frame decode misses while scanning
          }
        );

        if (mountedRef.current) {
          setActiveCameraIdx(safeIdx);
          setCameraActive(true);
        }
      } catch (err) {
        await stopCamera();
        if (mountedRef.current) {
          setCameraError(mapCameraErrorMessage(err));
        }
      } finally {
        if (mountedRef.current) {
          setStarting(false);
        }
      }
    },
    [disabled, onDecoded, readerElementId, stopCamera]
  );

  const handleStartCamera = async () => {
    let list = cameras;
    let initialIdx = activeCameraIdx;
    if (list.length === 0) {
      try {
        const { Html5Qrcode } = await loadHtml5Qrcode();
        list = await Html5Qrcode.getCameras();
        if (mountedRef.current) setCameras(list);
        const rearIdx = list.findIndex((c) => /back|rear|environment/i.test(c.label || ''));
        if (rearIdx >= 0) initialIdx = rearIdx;
      } catch {
        list = [];
      }
    }
    await startCameraWithTarget(list, initialIdx);
  };

  const handleSwitchCamera = async () => {
    if (cameras.length < 2) return;
    const nextIdx = (activeCameraIdx + 1) % cameras.length;
    await startCameraWithTarget(cameras, nextIdx);
  };

  const handleScanImageFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError('');
    setScanningFile(true);
    try {
      await stopCamera();
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await loadHtml5Qrcode();
      const tempScanner = new Html5Qrcode(readerElementId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      try {
        const decodedText = await tempScanner.scanFile(file, false);
        const trimmed = String(decodedText || '').trim();
        if (!trimmed) {
          setCameraError('Không tìm thấy mã QR hợp lệ trong ảnh đã chọn.');
        } else if (typeof onDecoded === 'function') {
          onDecoded(trimmed);
        }
      } finally {
        try {
          tempScanner.clear();
        } catch {
          // Ignore cleanup errors
        }
      }
    } catch {
      setCameraError(
        'Không thể đọc mã QR từ ảnh này. Hãy chọn ảnh chụp vé QR rõ nét hoặc dán mã đối soát.'
      );
    } finally {
      if (mountedRef.current) {
        setScanningFile(false);
      }
    }
  };

  return (
    <div className="space-y-3">
      {/* Mode & Camera Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              type="button"
              disabled={disabled || starting || scanningFile}
              onClick={handleStartCamera}
              className="inline-flex items-center gap-1.5 rounded-xl bg-eco-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-eco-800 disabled:opacity-50"
            >
              {starting ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              <span>{starting ? 'Đang mở Camera...' : 'Bật Camera quét QR'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 rounded-xl bg-crimson-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-crimson-700"
            >
              <CameraOff className="h-3.5 w-3.5" />
              <span>Tắt Camera</span>
            </button>
          )}

          {cameraActive && cameras.length > 1 && (
            <button
              type="button"
              disabled={starting}
              onClick={handleSwitchCamera}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              <SwitchCamera className="h-3.5 w-3.5 text-eco-700" />
              <span>Đổi Camera</span>
            </button>
          )}
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleScanImageFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={disabled || starting || scanningFile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <ImageUp className="h-3.5 w-3.5 text-eco-700" />
            <span>{scanningFile ? 'Đang đọc ảnh...' : 'Quét từ ảnh QR'}</span>
          </button>
        </div>
      </div>

      {/* Viewfinder Container (Always mounts the target div for Html5Qrcode) */}
      <div className="relative overflow-hidden rounded-2xl border-4 border-slate-800 bg-slate-900 shadow-inner">
        <div
          id={readerElementId}
          className={
            cameraActive ? 'min-h-[260px] w-full [&_video]:w-full [&_video]:rounded-xl' : 'hidden'
          }
        />

        {!cameraActive && (
          <div className="relative flex h-52 flex-col items-center justify-center">
            <div className="relative flex h-36 w-36 items-center justify-center rounded-2xl border-2 border-dashed border-emerald-400/60">
              <div className="absolute -left-1 -top-1 h-5 w-5 rounded-tl-lg border-l-4 border-t-4 border-emerald-400" />
              <div className="absolute -right-1 -top-1 h-5 w-5 rounded-tr-lg border-r-4 border-t-4 border-emerald-400" />
              <div className="absolute -bottom-1 -left-1 h-5 w-5 rounded-bl-lg border-b-4 border-l-4 border-emerald-400" />
              <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-br-lg border-b-4 border-r-4 border-emerald-400" />
              <div className="animate-scan-laser absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_10px_#34d399]" />
              <QrCode className="h-12 w-12 text-emerald-400/25" />
            </div>
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-black/50 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Bật Camera để quét trực tiếp hoặc dùng máy quét / dán mã bên dưới</span>
            </div>
          </div>
        )}

        {cameraActive && (
          <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/90 px-3 py-2 text-[11px] text-emerald-300">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              Đưa mã QR của khách vào giữa khung hình — tự động xác thực Bước 1
            </span>
            {cameras[activeCameraIdx]?.label && (
              <span className="hidden max-w-[160px] truncate text-slate-400 sm:inline">
                {cameras[activeCameraIdx].label}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Friendly Camera Error Feedback */}
      {cameraError && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-urgent-600" />
          <p className="leading-relaxed">{cameraError}</p>
        </div>
      )}
    </div>
  );
}
