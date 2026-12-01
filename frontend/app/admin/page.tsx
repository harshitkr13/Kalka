'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Database,
  Activity,
  ShieldCheck,
  KeyRound,
  ExternalLink,
  UserCog,
  FileText,
  Briefcase,
  BookOpen,
  Newspaper,
  Inbox,
  Image as ImageIcon,
  MapPin,
  Users,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { StatusCard } from '@/components/admin/StatusCard';
import {
  DashboardCountPair,
  DashboardOverviewData,
  fetchDashboardOverview,
} from '@/lib/api/adminOperations';

function formatPairValue(pair?: DashboardCountPair, primaryKey: 'published' | 'activeTotal' | 'active' = 'published'): string {
  if (!pair || pair.unavailable) return 'Unavailable';
  const val = pair[primaryKey];
  return typeof val === 'number' ? String(val) : 'Unavailable';
}

export default function AdminDashboardPage() {
  const { user, systemHealth, refreshHealth } = useAdminAuth();
  const [overview, setOverview] = useState<DashboardOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!user) return;
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const res = await fetchDashboardOverview();
        if (!active) return;
        if (res.success && res.data) {
          setOverview(res.data);
        } else {
          setOverviewError(res.error || 'Unable to load operational metrics.');
        }
      } catch {
        if (active) setOverviewError('Network error retrieving dashboard telemetry.');
      } finally {
        if (active) setOverviewLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user, reloadNonce, systemHealth?.status]);

  if (!user) {
    return null;
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const isDbConnected = systemHealth?.database === 'connected';
  const dbStatus = isDbConnected ? 'Connected' : 'Connecting';
  const dbDetail = isDbConnected
    ? 'MongoDB database operational'
    : 'Attempting connection to database cluster';

  const isApiHealthy = systemHealth?.status === 'healthy';
  const apiStatus = isApiHealthy ? 'Operational' : 'Degraded';
  const apiDetail = systemHealth?.uptime
    ? `Node.js (${systemHealth.environment}) • Uptime ${Math.floor(systemHealth.uptime / 60)}m`
    : 'API gateway active';

  const sessionStatus = 'Active';
  const sessionDetail = 'HttpOnly cookie authenticated via Google OAuth 2.0';
  const rbacStatus = user.role;
  const rbacDetail = `${user.permissions?.length || 0} backend permissions verified for current role`;

  const metrics = overview?.metrics;

  interface MetricCardItem {
    title: string;
    value: string;
    detail: string;
    href: string;
    icon: React.ElementType;
    unavailable?: boolean;
  }

  const cards: MetricCardItem[] = [];
  if (metrics?.content) {
    cards.push({
      title: 'Services Catalog',
      value: formatPairValue(metrics.content.services, 'published'),
      detail: metrics.content.services.unavailable
        ? 'Count temporarily unavailable'
        : `Published of ${metrics.content.services.total ?? 0} total`,
      href: '/admin/services',
      icon: FileText,
      unavailable: metrics.content.services.unavailable,
    });
    cards.push({
      title: 'Industries Served',
      value: formatPairValue(metrics.content.industries, 'published'),
      detail: metrics.content.industries.unavailable
        ? 'Count temporarily unavailable'
        : `Published of ${metrics.content.industries.total ?? 0} total`,
      href: '/admin/industries',
      icon: Briefcase,
      unavailable: metrics.content.industries.unavailable,
    });
    cards.push({
      title: 'Insights & Articles',
      value: formatPairValue(metrics.content.insights, 'published'),
      detail: metrics.content.insights.unavailable
        ? 'Count temporarily unavailable'
        : `${metrics.content.insights.draft ?? 0} in draft review`,
      href: '/admin/insights',
      icon: BookOpen,
      unavailable: metrics.content.insights.unavailable,
    });
  }

  if (metrics?.news) {
    cards.push({
      title: 'Company News',
      value: formatPairValue(metrics.news, 'published'),
      detail: metrics.news.unavailable
        ? 'Count temporarily unavailable'
        : `${metrics.news.draft ?? 0} draft • ${metrics.news.total ?? 0} total`,
      href: '/admin/news',
      icon: Newspaper,
      unavailable: metrics.news.unavailable,
    });
  }

  if (metrics?.mediaLibrary) {
    cards.push({
      title: 'Media Library',
      value: formatPairValue(metrics.mediaLibrary, 'active'),
      detail: metrics.mediaLibrary.unavailable
        ? 'Count temporarily unavailable'
        : `Active assets (${metrics.mediaLibrary.attentionNeeded ?? 0} needing review)`,
      href: '/admin/media-assets',
      icon: ImageIcon,
      unavailable: metrics.mediaLibrary.unavailable,
    });
  }

  if (metrics?.offices) {
    cards.push({
      title: 'Office Locations',
      value: formatPairValue(metrics.offices, 'published'),
      detail: metrics.offices.unavailable
        ? 'Count temporarily unavailable'
        : `Published of ${metrics.offices.total ?? 0} total`,
      href: '/admin/offices',
      icon: MapPin,
      unavailable: metrics.offices.unavailable,
    });
  }

  if (metrics?.leads) {
    cards.push({
      title: 'Client Inquiries',
      value: metrics.leads.unavailable ? 'Unavailable' : String(metrics.leads.newCount ?? 0),
      detail: metrics.leads.unavailable
        ? 'Count temporarily unavailable'
        : `New inquiries • ${metrics.leads.urgentOpen ?? 0} urgent • ${metrics.leads.activeTotal ?? 0} active`,
      href: '/admin/leads',
      icon: Inbox,
      unavailable: metrics.leads.unavailable,
    });
  }

  if (metrics?.careers || metrics?.applications) {
    const appPair = metrics.applications;
    const careerPair = metrics.careers;
    cards.push({
      title: 'Careers & Hiring',
      value: appPair
        ? appPair.unavailable
          ? 'Unavailable'
          : String(appPair.receivedCount ?? 0)
        : formatPairValue(careerPair, 'published'),
      detail: appPair
        ? appPair.unavailable
          ? 'Count temporarily unavailable'
          : `New applications (${appPair.activeTotal ?? 0} active) • ${careerPair?.published ?? 0} open roles`
        : `${careerPair?.published ?? 0} open published roles`,
      href: '/admin/careers',
      icon: Briefcase,
      unavailable: Boolean(appPair?.unavailable || careerPair?.unavailable),
    });
  }

  if (metrics?.users) {
    cards.push({
      title: 'Admin Accounts',
      value: formatPairValue(metrics.users, 'active'),
      detail: metrics.users.unavailable
        ? 'Count temporarily unavailable'
        : `Active of ${metrics.users.total ?? 0} provisioned users`,
      href: '/admin/users',
      icon: Users,
      unavailable: metrics.users.unavailable,
    });
  }

  return (
    <div className="space-y-10">
      {/* 1. Welcome Header */}
      <div className="p-8 rounded-2xl bg-gradient-to-r from-slate-900/90 via-slate-900/70 to-slate-950 border border-slate-800/80 shadow-xl backdrop-blur-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium tracking-wider uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Session Verified
              </span>
              <span className="text-xs text-slate-500">•</span>
              <span className="text-xs font-mono text-slate-400">
                Role: <span className="text-amber-300 font-semibold">{user.role}</span>
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif font-bold text-white tracking-tight">
              {greeting}, {user.name}
            </h1>

            <p className="text-sm text-slate-400 max-w-2xl font-sans leading-relaxed">
              Manage Kalka Co. editorial content, company news, global website configuration, offices, inquiries, and recruitment under role-based access governance.
            </p>
          </div>

          <div className="flex flex-wrap md:flex-col gap-2.5 flex-shrink-0">
            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-xs font-medium text-slate-200 hover:text-white transition-all shadow-sm"
            >
              <span>View Public Website</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </Link>

            <Link
              href="/admin/settings/profile"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-xs font-medium text-amber-300 transition-all shadow-sm"
            >
              <UserCog className="w-3.5 h-3.5 text-amber-400" />
              <span>Security &amp; Profile</span>
            </Link>
          </div>
        </div>
      </div>

      {/* 2. Live Infrastructure Telemetry */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <h2 className="text-sm font-mono uppercase tracking-widest text-slate-400 font-semibold">
            Live System Infrastructure
          </h2>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
            Real Backend Telemetry
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <StatusCard
            label="Database Cluster"
            value={dbStatus}
            detail={dbDetail}
            icon={Database}
            status={isDbConnected ? 'healthy' : 'warning'}
          />
          <StatusCard
            label="API Gateway"
            value={apiStatus}
            detail={apiDetail}
            icon={Activity}
            status={isApiHealthy ? 'healthy' : 'warning'}
          />
          <StatusCard
            label="Auth Protocol"
            value={sessionStatus}
            detail={sessionDetail}
            icon={KeyRound}
            status="active"
          />
          <StatusCard
            label="Access Governance"
            value={rbacStatus}
            detail={rbacDetail}
            icon={ShieldCheck}
            status="healthy"
          />
        </div>
      </div>

      {/* 3. Role-Authorized Operational Metrics */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-mono uppercase tracking-widest text-slate-400 font-semibold">
              Authorized Operations &amp; CMS Metrics
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live database counts scoped strictly to your verified backend permissions.
            </p>
          </div>
        </div>

        {overviewError && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{overviewError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                void refreshHealth();
                setReloadNonce((n) => n + 1);
              }}
              className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 transition-colors"
            >
              Retry Telemetry
            </button>
          </div>
        )}

        {overviewLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-28 rounded-xl bg-slate-900/50 border border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {cards.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.title}
                  href={card.href}
                  className="group p-5 rounded-xl bg-slate-900/70 hover:bg-slate-900 border border-slate-800 hover:border-amber-500/40 transition-all space-y-2.5 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase tracking-wider text-slate-400 group-hover:text-slate-200">
                      {card.title}
                    </span>
                    <Icon className="w-4 h-4 text-amber-400" />
                  </div>
                  <div
                    className={`text-2xl font-serif font-bold ${
                      card.unavailable ? 'text-amber-300 text-lg' : 'text-white'
                    }`}
                  >
                    {card.value}
                  </div>
                  <p className="text-[11px] text-slate-400">{card.detail}</p>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Authorized Recent Editorial Activity */}
      {overview && overview.recentUpdates.length > 0 && (
        <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <Clock className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-serif font-bold text-white">
              Recent Content Updates
            </h2>
          </div>
          <div className="divide-y divide-slate-800/70">
            {overview.recentUpdates.map((item) => {
              const hasSafeHref =
                typeof item.href === 'string' &&
                item.href.startsWith('/admin/') &&
                !item.href.startsWith('//');
              const rowInner = (
                <>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">
                        {item.module}
                      </span>
                      <span className="text-xs font-medium text-white truncate">{item.title}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-[11px] font-mono text-slate-400">
                    <span className="capitalize">{item.status}</span>
                    <span>{new Date(item.updatedAt).toLocaleDateString('en-GB')}</span>
                  </div>
                </>
              );
              return hasSafeHref ? (
                <Link
                  key={`${item.module}-${item.id}`}
                  href={item.href}
                  className="flex items-center justify-between gap-4 py-3 hover:bg-slate-800/40 px-2 rounded-lg transition-colors"
                >
                  {rowInner}
                </Link>
              ) : (
                <div
                  key={`${item.module}-${item.id}`}
                  className="flex items-center justify-between gap-4 py-3 px-2 rounded-lg text-slate-400"
                >
                  {rowInner}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
