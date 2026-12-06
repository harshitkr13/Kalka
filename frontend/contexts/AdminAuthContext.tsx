'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { AuthUser, fetchCurrentUserSession, logoutUser } from '@/lib/auth';
import { fetchSystemHealth, SystemHealth } from '@/lib/api';
import { backendAvailabilityCoordinator } from '@/lib/availability/backendAvailability';

export type AdminAuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unavailable';

interface AdminAuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authStatus?: AdminAuthStatus;
  error: string | null;
  systemHealth: SystemHealth | null;
  refreshUser: () => Promise<void>;
  refreshHealth: () => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (roles: string[]) => boolean;
  hasPermission: (permission: string) => boolean;
}

const AdminAuthContext = createContext<AdminAuthContextValue | undefined>(undefined);

export const AdminAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const router = useRouter();
  const pathname = usePathname();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const initializedRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    const releaseConsumer = backendAvailabilityCoordinator.acquireConsumer();
    return () => {
      isMountedRef.current = false;
      releaseConsumer();
    };
  }, []);

  const refreshHealth = useCallback(async () => {
    const health = await fetchSystemHealth();
    if (isMountedRef.current) {
      setSystemHealth(health);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      setError(null);
      const sessionResult = await fetchCurrentUserSession();
      if (!isMountedRef.current) return;

      if (sessionResult.status === 'authenticated') {
        setUser(sessionResult.user);
        setAuthStatus('authenticated');
        return;
      }

      if (sessionResult.status === 'unauthenticated') {
        setUser(null);
        setAuthStatus('unauthenticated');
        return;
      }

      // Cold start / gateway unavailability must NOT overwrite a verified user with null -> /admin/login
      setAuthStatus('unavailable');
      setError(sessionResult.reason);
      void backendAvailabilityCoordinator.ensureReady();
    } catch {
      if (!isMountedRef.current) return;
      setAuthStatus('unavailable');
      setError('Unable to reach authentication service while server is warming up.');
      void backendAvailabilityCoordinator.ensureReady();
    }
  }, []);

  // Initial load on mount
  useEffect(() => {
    let isMounted = true;

    async function initialize() {
      try {
        const [sessionResult, health] = await Promise.all([
          fetchCurrentUserSession(),
          fetchSystemHealth(),
        ]);

        if (!isMounted) return;

        setSystemHealth(health);

        if (sessionResult.status === 'authenticated') {
          setUser(sessionResult.user);
          setAuthStatus('authenticated');
          setLoading(false);
          initializedRef.current = true;
          return;
        }

        if (sessionResult.status === 'unauthenticated') {
          setUser(null);
          setAuthStatus('unauthenticated');
          setLoading(false);
          initializedRef.current = true;

          if (pathname !== '/admin/login') {
            router.replace('/admin/login');
          }
          return;
        }

        // Backend unavailable / cold-starting: keep guard in recovery state without forced redirect to /admin/login
        setAuthStatus('unavailable');
        setError(sessionResult.reason);
        setLoading(false);
        initializedRef.current = true;
        void backendAvailabilityCoordinator.ensureReady();
      } catch {
        if (!isMounted) return;
        setAuthStatus('unavailable');
        setError('Unable to reach authentication service while server is warming up.');
        setLoading(false);
        initializedRef.current = true;
        void backendAvailabilityCoordinator.ensureReady();
      }
    }

    initialize();

    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track availability transitions globally across initial outages AND mid-session outages:
  // whenever availability becomes degraded, mark health degraded so UI doesn't display stale healthy telemetry;
  // whenever availability transitions back to 'ready', unconditionally revalidate /api/auth/me & /api/health
  // so revoked or expired administrators cannot retain access via cached frontend state.
  useEffect(() => {
    let previousStatus = backendAvailabilityCoordinator.getState().status;

    const unsubscribe = backendAvailabilityCoordinator.subscribe(
      (availability) => {
        if (
          availability.status === 'unavailable' ||
          availability.status === 'timed_out'
        ) {
          setSystemHealth((prev) =>
            prev ? { ...prev, ready: false, status: 'unavailable', database: 'disconnected' } : prev
          );
        }

        const transitionedToReady =
          availability.status === 'ready' &&
          (previousStatus === 'checking' ||
            previousStatus === 'unavailable' ||
            previousStatus === 'timed_out');
        previousStatus = availability.status;

        if (transitionedToReady) {
          void (async () => {
            const [sessionResult, health] = await Promise.all([
              fetchCurrentUserSession(),
              fetchSystemHealth(),
            ]);
            if (!isMountedRef.current) return;

            if (health) {
              setSystemHealth(health);
            }

            if (sessionResult.status === 'authenticated') {
              setUser(sessionResult.user);
              setAuthStatus('authenticated');
              setError(null);
            } else if (sessionResult.status === 'unauthenticated') {
              setUser(null);
              setAuthStatus('unauthenticated');
              setError(null);
              if (pathname !== '/admin/login') {
                router.replace('/admin/login');
              }
            }
          })();
        }
      },
      { passive: true }
    );

    return () => {
      unsubscribe();
    };
  }, [pathname, router]);

  // Protect routes on subsequent pathname changes ONLY when confirmed unauthenticated
  useEffect(() => {
    if (!initializedRef.current || loading) return;

    if (authStatus === 'unauthenticated' && !user && pathname !== '/admin/login') {
      router.replace('/admin/login');
    }
  }, [pathname, user, authStatus, loading, router]);

  const logout = useCallback(async () => {
    setLoading(true);
    await logoutUser();
    setUser(null);
    setAuthStatus('unauthenticated');
    setLoading(false);
    router.replace('/admin/login');
  }, [router]);

  const hasRole = useCallback(
    (roles: string[]): boolean => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  const hasPermission = useCallback(
    (permission: string): boolean => {
      if (!user) return false;
      if (user.role === 'SUPER_ADMIN') return true;
      return user.permissions?.includes(permission) ?? false;
    },
    [user]
  );

  return (
    <AdminAuthContext.Provider
      value={{
        user,
        loading,
        authStatus,
        error,
        systemHealth,
        refreshUser,
        refreshHealth,
        logout,
        hasRole,
        hasPermission,
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
};

export function useAdminAuth(): AdminAuthContextValue {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error('useAdminAuth must be used within an AdminAuthProvider');
  }
  return context;
}
