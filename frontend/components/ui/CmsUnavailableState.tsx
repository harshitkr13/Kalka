'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import { companyConfig } from '@/lib/config/company';
import { useBackendAvailability } from '@/contexts/BackendAvailabilityContext';
import { BackendConnectionBanner } from './BackendConnectionBanner';

// Tracks the latest readiness episode (`lastReadyAt` epoch) automatically refreshed per route path
// so persistent endpoint-specific 503s never trigger unbounded refreshes across arbitrary time elapsed.
const autoRefreshedEpisodeByPath = new Map<string, number>();

export function __resetCmsAutoRefreshStateForTests(): void {
  autoRefreshedEpisodeByPath.clear();
}

function tryAcquireRouteRefresh(pathname: string, episodeKey: number): boolean {
  const prevEpisode = autoRefreshedEpisodeByPath.get(pathname);
  if (prevEpisode !== undefined && prevEpisode === episodeKey) {
    return false;
  }
  if (autoRefreshedEpisodeByPath.size >= 50) {
    autoRefreshedEpisodeByPath.clear();
  }
  autoRefreshedEpisodeByPath.set(pathname, episodeKey);
  return true;
}

export interface CmsUnavailableStateProps {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  autoRecover?: boolean;
}

export const CmsUnavailableState: React.FC<CmsUnavailableStateProps> = ({
  title = 'Information Temporarily Unavailable',
  description = 'We are unable to retrieve live published records right now. Please refresh in a moment or contact our advisory desk directly.',
  backHref,
  backLabel = 'Return Home',
  autoRecover = true,
}) => {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const { status, lastReadyAt, acquireConsumer, retry } = useBackendAvailability();
  const hasTriggeredRefreshRef = useRef(false);
  const statusOnMountRef = useRef(status);

  useEffect(() => {
    if (!autoRecover) return;
    if (statusOnMountRef.current === 'ready') {
      const episodeKey = lastReadyAt ?? 0;
      if (autoRefreshedEpisodeByPath.get(pathname) !== episodeKey) {
        statusOnMountRef.current = 'checking';
        void retry();
      }
    }
    return acquireConsumer?.();
  }, [acquireConsumer, autoRecover, lastReadyAt, pathname, retry]);

  useEffect(() => {
    if (!autoRecover || hasTriggeredRefreshRef.current) return;
    if (status === 'ready') {
      const episodeKey = lastReadyAt ?? 0;
      hasTriggeredRefreshRef.current = true;
      if (tryAcquireRouteRefresh(pathname, episodeKey)) {
        router.refresh();
      }
    }
  }, [autoRecover, lastReadyAt, pathname, router, status]);

  const handleManualRetry = useCallback(async () => {
    autoRefreshedEpisodeByPath.delete(pathname);
    const result = await retry();
    if (result.ready) {
      hasTriggeredRefreshRef.current = true;
      router.refresh();
    }
  }, [pathname, retry, router]);

  return (
    <div
      role="status"
      className="p-6 sm:p-10 rounded-xl bg-white border border-amber-200 text-center max-w-2xl mx-auto space-y-5 shadow-sm"
    >
      <div className="w-12 h-12 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
        <AlertTriangle className="w-6 h-6" aria-hidden="true" />
      </div>
      <div className="space-y-2">
        <h2 className="font-serif text-xl sm:text-2xl font-bold text-navy">{title}</h2>
        <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
        <p className="text-xs text-slate-500">
          Direct Desk:{' '}
          <a
            href={companyConfig.emailHref}
            className="text-navy font-semibold underline font-mono break-all"
          >
            {companyConfig.email}
          </a>
        </p>
      </div>

      <BackendConnectionBanner
        variant="public"
        autoStart={autoRecover}
        hideWhenHealthy={status === 'ready'}
        hideRetryControl
      />

      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
        {status !== 'checking' && (
          <button
            type="button"
            onClick={() => void handleManualRetry()}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-md bg-navy hover:bg-navy-surface text-white text-xs font-semibold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <RefreshCw className="w-3.5 h-3.5 text-gold" aria-hidden="true" />
            <span>Retry Loading</span>
          </button>
        )}

        {backHref && (
          <Link
            href={backHref}
            className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] text-xs font-semibold uppercase tracking-wider text-navy hover:text-gold-dark transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{backLabel}</span>
          </Link>
        )}
      </div>
    </div>
  );
};
