'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  backendAvailabilityCoordinator,
  BackendAvailabilityState,
  ReadinessCheckResult,
} from '@/lib/availability/backendAvailability';

interface BackendAvailabilityContextValue extends BackendAvailabilityState {
  acquireConsumer?: () => () => void;
  ensureReady: (options?: { force?: boolean }) => Promise<ReadinessCheckResult>;
  retry: () => Promise<ReadinessCheckResult>;
  cancel: () => void;
  markUnavailable: (reason?: string) => void;
  markReady: () => void;
}

const BackendAvailabilityContext = createContext<BackendAvailabilityContextValue | undefined>(
  undefined
);

export const BackendAvailabilityProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<BackendAvailabilityState>(() =>
    backendAvailabilityCoordinator.getState()
  );

  useEffect(() => {
    setState(backendAvailabilityCoordinator.getState());
    const unsubscribe = backendAvailabilityCoordinator.subscribe(
      (next) => {
        setState(next);
      },
      { passive: true }
    );
    return () => {
      unsubscribe();
    };
  }, []);

  const acquireConsumer = useCallback(() => backendAvailabilityCoordinator.acquireConsumer(), []);

  const ensureReady = useCallback(
    (options?: { force?: boolean }) => backendAvailabilityCoordinator.ensureReady(options),
    []
  );

  const retry = useCallback(() => backendAvailabilityCoordinator.retry(), []);
  const cancel = useCallback(() => backendAvailabilityCoordinator.cancel(), []);
  const markUnavailable = useCallback(
    (reason?: string) => backendAvailabilityCoordinator.markUnavailable(reason),
    []
  );
  const markReady = useCallback(() => backendAvailabilityCoordinator.markReady(), []);

  return (
    <BackendAvailabilityContext.Provider
      value={{
        ...state,
        acquireConsumer,
        ensureReady,
        retry,
        cancel,
        markUnavailable,
        markReady,
      }}
    >
      {children}
    </BackendAvailabilityContext.Provider>
  );
};

export function useBackendAvailability(): BackendAvailabilityContextValue {
  const ctx = useContext(BackendAvailabilityContext);
  if (ctx) {
    return ctx;
  }

  // Safe SSR / isolated test fallback without throwing when Provider isn't mounted
  return {
    ...backendAvailabilityCoordinator.getState(),
    acquireConsumer: () => backendAvailabilityCoordinator.acquireConsumer(),
    ensureReady: (options?: { force?: boolean }) =>
      backendAvailabilityCoordinator.ensureReady(options),
    retry: () => backendAvailabilityCoordinator.retry(),
    cancel: () => backendAvailabilityCoordinator.cancel(),
    markUnavailable: (reason?: string) => backendAvailabilityCoordinator.markUnavailable(reason),
    markReady: () => backendAvailabilityCoordinator.markReady(),
  };
}
