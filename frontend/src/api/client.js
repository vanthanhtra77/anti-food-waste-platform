import axios from 'axios';
import { updateServerClockSkew } from '../utils/format';

const ACCESS_TOKEN_KEY = 'afw_access_token';

let inMemoryAccessToken = localStorage.getItem(ACCESS_TOKEN_KEY) || null;
let refreshPromise = null;
let onUnauthorizedCallback = null;

export function setAccessToken(token) {
  inMemoryAccessToken = token || null;
  if (token) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
  }
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function setOnUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}

/**
 * Unwraps backend payloads whether wrapped in { success, data } or returned directly.
 */
export function unwrapPayload(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    Object.prototype.hasOwnProperty.call(payload, 'success') &&
    Object.prototype.hasOwnProperty.call(payload, 'data') &&
    payload.data !== undefined
  ) {
    return payload.data;
  }
  return payload;
}

/**
 * Extracts user-friendly Vietnamese message from RFC 7807 ProblemDetails or Axios error.
 */
export function extractApiError(
  error,
  fallback = 'Đã xảy ra lỗi kết nối máy chủ. Vui lòng thử lại.'
) {
  const res = error?.response;
  const data = res?.data;
  if (data && typeof data === 'object') {
    const detail = data.detail || data.message || data.title;
    const code = data.code || null;
    const status = data.status || res?.status || 500;
    const invalidParams = Array.isArray(data.invalid_params) ? data.invalid_params : [];
    const paramSummary =
      invalidParams.length > 0
        ? ` (${invalidParams.map((p) => `${p.field}: ${p.reason}`).join('; ')})`
        : '';
    return {
      status,
      code,
      title: data.title || 'Error',
      detail: detail ? `${detail}${paramSummary}` : fallback,
      invalid_params: invalidParams,
      raw: data,
    };
  }
  return {
    status: res?.status || 0,
    code: 'NETWORK_ERROR',
    title: 'Network Error',
    detail:
      error?.message === 'Network Error'
        ? 'Không thể kết nối đến Backend API (cổng 4000).'
        : error?.message || fallback,
    invalid_params: [],
    raw: null,
  };
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

function syncClockFromResponse(response) {
  if (!response) return;
  const headers = response.headers || {};
  const serverTimeHeader =
    headers['x-server-time'] ||
    headers['x-server-timestamp'] ||
    response.data?.server_time ||
    response.data?.data?.server_time;
  if (serverTimeHeader) {
    updateServerClockSkew(serverTimeHeader);
  }
}

api.interceptors.request.use((config) => {
  if (inMemoryAccessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    syncClockFromResponse(response);
    return response;
  },
  async (error) => {
    if (error?.response) {
      syncClockFromResponse(error.response);
    }

    const originalRequest = error?.config;
    const status = error?.response?.status;
    const url = originalRequest?.url || '';

    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout');

    // Automatically refresh expired access tokens using HttpOnly Refresh Cookie
    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
            .then((res) => {
              syncClockFromResponse(res);
              const unwrapped = unwrapPayload(res.data);
              const newToken = unwrapped?.access_token;
              if (!newToken) throw new Error('No access_token in refresh response');
              setAccessToken(newToken);
              return newToken;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }
        const freshToken = await refreshPromise;
        originalRequest.headers.Authorization = `Bearer ${freshToken}`;
        return api(originalRequest);
      } catch (refreshErr) {
        setAccessToken(null);
        if (typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback();
        }
        return Promise.reject(refreshErr);
      }
    }

    return Promise.reject(error);
  }
);

export function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export default api;
