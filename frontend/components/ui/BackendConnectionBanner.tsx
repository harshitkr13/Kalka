'use client';

import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Loader2, RefreshCw, WifiOff, X } from 'lucide-react';
import { useBackendAvailability } from '@/contexts/BackendAvailabilityContext';

export interface BackendConnectionBannerProps {
  variant?: 'public' | 'admin';
  title?: string;
  description?: string;
  autoStart?: boolean;
  hideWhenHealthy?: boolean;
  hideRetryControl?: boolean;
  onRecovered?: () => void;
  className?: string;
}

export const BackendConnectionBanner: React.FC<BackendConnectionBannerProps> = ({
  variant = 'public',
  title,
  description,
  autoStart = false,
  hideWhenHealthy = false,
  hideRetryControl = false,
  onRecovered,
  className = '',
}) => {
  const {
    status,
    attemptCount,
    elapsedMs,
    lastError,
    isOffline,
    acquireConsumer,
    ensureReady,
    retry,
    cancel,
  } = useBackendAvailability();

  const prevStatusRef = useRef(status);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    if (!autoStart && hideWhenHealthy && (status === 'ready' || status === 'unknown')) {
      return;
    }
    return acquireConsumer?.();
  }, [acquireConsumer, autoStart, hideWhenHealthy, status]);

  useEffect(() => {
    if (autoStart && !autoStartedRef.current && status !== 'ready') {
      autoStartedRef.current = true;
      void ensureReady();
    }
  }, [autoStart, ensureReady, status]);

  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;

    if (status === 'ready' && prev !== 'ready' && onRecovered) {
      onRecovered();
    }
  }, [status, onRecovered]);

  if (hideWhenHealthy && (status === 'ready' || status === 'unknown')) {
    return null;
  }

  const isChecking = status === 'checking';
  const isTimedOut = status === 'timed_out';
  const isReady = status === 'ready';

  const resolvedTitle =
    title ||
    (isReady
      ? 'Services Connected'
      : isOffline
      ? 'Internet Connection Offline'
      : isTimedOut
      ? 'Services Taking Longer Than Expected'
      : 'Connecting to our services');

  const resolvedDescription =
    description ||
    (isReady
      ? 'Live services are responding normally.'
      : isOffline
      ? 'Your device appears offline. Please reconnect to the internet and select Retry.'
      : isTimedOut
      ? lastError ||
        'Our server is taking longer than expected to respond. Please select Retry in a moment.'
      : 'Our server is starting or temporarily unavailable. This may take about a minute.');

  const elapsedSeconds = Math.max(0, Math.floor(elapsedMs / 1000));

  const liveAnnouncement = isChecking
    ? attemptCount > 0
      ? `Connecting to our services. Startup check attempt ${attemptCount}.`
      : 'Connecting to our services. This may take about a minute.'
    : isReady
    ? 'Services connected.'
    : isTimedOut
    ? 'Backend connection timed out. Retry available.'
    : 'Backend connection paused or unavailable. Retry available.';

  if (variant === 'admin') {
    return (
      <section
        aria-label="Backend service availability"
        className={`rounded-xl border border-amber-500/30 bg-slate-900/90 p-5 text-left shadow-lg backdrop-blur-md ${className}`}
      >
        <span className="sr-only" role="status" aria-live="polite">
          {liveAnnouncement}
        </span>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0 text-amber-400">
              {isChecking ? (
                <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : isOffline ? (
                <WifiOff className="w-5 h-5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-base font-bold text-slate-100">
                  {resolvedTitle}
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20">
                  {isChecking ? 'Warming up (~1 min est.)' : isReady ? 'Operational' : 'Waiting'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {resolvedDescription}
              </p>
              {isChecking && (
                <p className="text-[11px] font-mono text-slate-400">
                  Elapsed: {elapsedSeconds}s{attemptCount > 0 ? ` • Check ${attemptCount}` : ''} • Estimate: up to ~1 minute
                </p>
              )}
            </div>
          </div>

          {!isReady && (isChecking || !hideRetryControl) && (
            <div className="flex items-center gap-2 shrink-0">
              {isChecking ? (
                <button
                  key="banner-cancel-admin"
                  type="button"
                  onClick={cancel}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  key="banner-retry-admin"
                  type="button"
                  onClick={() => void retry()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Backend service availability"
      className={`rounded-xl border border-navy/15 bg-navy/[0.03] p-5 text-left shadow-subtle ${className}`}
    >
      <span className="sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </span>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-full bg-navy/5 border border-gold/40 flex items-center justify-center shrink-0 text-navy">
            {isChecking ? (
              <Loader2 className="w-5 h-5 text-gold-dark animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : isOffline ? (
              <WifiOff className="w-5 h-5 text-amber-700" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-700" aria-hidden="true" />
            )}
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-base font-bold text-navy">
                {resolvedTitle}
              </h3>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-gold/15 text-navy border border-gold/30">
                {isChecking ? 'Starting (~1 min est.)' : isReady ? 'Connected' : 'Paused'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {resolvedDescription}
            </p>
            {isChecking && (
              <p className="text-[11px] font-mono text-slate-500">
                Elapsed: {elapsedSeconds}s{attemptCount > 0 ? ` • Attempt ${attemptCount}` : ''} • Typical startup: ~1 minute
              </p>
            )}
          </div>
        </div>

        {!isReady && (isChecking || !hideRetryControl) && (
          <div className="flex items-center gap-2 shrink-0">
            {isChecking ? (
              <button
                key="banner-cancel-public"
                type="button"
                onClick={cancel}
                className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                key="banner-retry-public"
                type="button"
                onClick={() => void retry()}
                className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-md bg-navy hover:bg-navy-surface text-white border border-navy-border text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                <RefreshCw className="w-3.5 h-3.5 text-gold" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
