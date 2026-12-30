import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getAccessToken, setAccessToken, setOnUnauthorized } from '../api/client';
import { authApi } from '../api/endpoints';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null);
      return null;
    }
    try {
      const profile = await authApi.getMe();
      setUser(profile);
      return profile;
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        clearSession();
      }
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      if (getAccessToken()) {
        try {
          const profile = await authApi.getMe();
          if (active) setUser(profile);
        } catch (err) {
          const status = err?.response?.status;
          if (active && (status === 401 || status === 403)) {
            clearSession();
          }
        }
      }
      if (active) setLoading(false);
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, [clearSession]);

  const login = useCallback(async ({ email, password }) => {
    const res = await authApi.login({ email, password });
    if (res?.access_token) {
      setAccessToken(res.access_token);
    }
    // Load rich /users/me profile (includes active_pending_orders, active_violations_30d, total_saved_kg, store)
    try {
      const profile = await authApi.getMe();
      setUser(profile);
      return profile;
    } catch {
      const fallbackUser = res?.user || null;
      setUser(fallbackUser);
      return fallbackUser;
    }
  }, []);

  const register = useCallback(async ({ email, password, full_name, phone }) => {
    const res = await authApi.register({ email, password, full_name, phone });
    if (res?.access_token) {
      setAccessToken(res.access_token);
    }
    try {
      const profile = await authApi.getMe();
      setUser(profile);
      return profile;
    } catch {
      const fallbackUser = res?.user || null;
      setUser(fallbackUser);
      return fallbackUser;
    }
  }, []);

  const registerMerchant = useCallback(async (payload) => {
    const res = await authApi.registerMerchant(payload);
    if (res?.access_token) {
      setAccessToken(res.access_token);
    }
    try {
      const profile = await authApi.getMe();
      setUser(profile);
      return profile;
    } catch {
      const fallbackUser = res?.user || null;
      setUser(fallbackUser);
      return fallbackUser;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session regardless of server response
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      register,
      registerMerchant,
      logout,
      refreshProfile,
    }),
    [user, loading, login, register, registerMerchant, logout, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
