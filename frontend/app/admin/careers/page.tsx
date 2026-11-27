'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  Edit3,
  Trash2,
  Plus,
  AlertCircle,
  Briefcase,
  Users,
  Eye,
  Search,
  RotateCcw,
} from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { ContentFilters } from '@/components/admin/cms/ContentFilters';
import { ContentTable, Column } from '@/components/admin/cms/ContentTable';
import { ContentStatusBadge } from '@/components/admin/cms/ContentStatusBadge';
import { DeleteConfirmationModal } from '@/components/admin/cms/DeleteConfirmationModal';
import { fetchAdminList, deleteAdminItem } from '@/lib/api/adminCms';
import {
  CareerApplicationListItem,
  CareerApplicationStatus,
  fetchAdminCareerApplications,
} from '@/lib/api/careerApplications';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

interface CareerItem {
  _id: string;
  title: string;
  slug: string;
  department: string;
  location: string;
  employmentType: string;
  experience: string;
  status: 'published' | 'draft' | 'closed' | 'archived';
  featured: boolean;
  applicationEmail?: string;
  updatedAt: string;
}

const APP_STATUS_BADGE: Record<CareerApplicationStatus, string> = {
  RECEIVED: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
  UNDER_REVIEW: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  SHORTLISTED: 'bg-purple-500/10 text-purple-300 border-purple-500/30',
  INTERVIEW_SCHEDULED: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
  SELECTED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REJECTED: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
};

export default function AdminCareersPage() {
  const { hasPermission } = useAdminAuth();
  const canManageOpenings = hasPermission('careers:manage');
  const canViewApplications = hasPermission('applications:view');

  const [activeTab, setActiveTab] = useState<'openings' | 'applications'>('openings');

  // Job Openings State
  const [careers, setCareers] = useState<CareerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [deletingItem, setDeletingItem] = useState<CareerItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Applications State (only loaded for roles holding applications:view)
  const [applications, setApplications] = useState<CareerApplicationListItem[]>([]);
  const [appLoading, setAppLoading] = useState(false);
  const [appError, setAppError] = useState<string | null>(null);
  const [appSearch, setAppSearch] = useState('');
  const [appStatus, setAppStatus] = useState('all');
  const [appCareerId, setAppCareerId] = useState('all');
  const [appArchived, setAppArchived] = useState<'active' | 'archived' | 'all'>('active');
  const [appPage, setAppPage] = useState(1);
  const [appTotalPages, setAppTotalPages] = useState(1);
  const [appTotal, setAppTotal] = useState(0);
  const [storageCleanupWarning, setStorageCleanupWarning] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && canViewApplications) {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('tab') === 'applications') {
        setActiveTab('applications');
      }
      if (qs.get('cleanupWarning') === '1') {
        setStorageCleanupWarning(true);
      }
    }
  }, [canViewApplications]);

  const loadCareers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminList<CareerItem>('careers', {
        page,
        limit: 15,
        search: search.trim() || undefined,
        status: status !== 'all' ? status : undefined,
      });

      if (res.success && res.data) {
        setCareers(res.data);
        const meta = (res as unknown as { meta?: { total: number; totalPages: number } }).meta;
        if (meta) {
          setTotal(meta.total);
          setTotalPages(meta.totalPages);
        } else {
          setTotal(res.data.length);
          setTotalPages(1);
        }
      } else {
        setError(res.error || 'Failed to load career listings');
      }
    } catch {
      setError('A network error occurred while retrieving job postings');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  const loadApplications = useCallback(async () => {
    if (!canViewApplications) return;
    setAppLoading(true);
    setAppError(null);
    try {
      const res = await fetchAdminCareerApplications({
        page: appPage,
        limit: 15,
        search: appSearch.trim() || undefined,
        status: appStatus !== 'all' ? appStatus : undefined,
        careerId: appCareerId !== 'all' ? appCareerId : undefined,
        archived: appArchived,
      });

      if (res.success && res.data) {
        setApplications(res.data);
        if (res.meta) {
          setAppTotal(res.meta.total);
          setAppTotalPages(res.meta.totalPages);
        } else {
          setAppTotal(res.data.length);
          setAppTotalPages(1);
        }
      } else {
        setAppError(res.error || 'Failed to load candidate applications');
      }
    } catch {
      setAppError('A network error occurred while loading candidate applications');
    } finally {
      setAppLoading(false);
    }
  }, [canViewApplications, appPage, appSearch, appStatus, appCareerId, appArchived]);

  useEffect(() => {
    loadCareers();
  }, [loadCareers]);

  useEffect(() => {
    if (activeTab === 'applications' && canViewApplications) {
      loadApplications();
    }
  }, [activeTab, canViewApplications, loadApplications]);

  const handleDelete = async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      const res = await deleteAdminItem('careers', deletingItem._id);
      if (res.success) {
        setDeletingItem(null);
        await loadCareers();
      } else {
        alert(res.error || 'Failed to delete position');
      }
    } catch {
      alert('Network error occurred while deleting career listing');
    } finally {
      setIsDeleting(false);
    }
  };

  const careerColumns: Column<CareerItem>[] = [
    {
      key: 'title',
      header: 'Role & Department',
      render: (item) => (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400">
            <Briefcase className="w-4 h-4" />
          </div>
          <div>
            <div className="font-medium text-slate-100">{item.title}</div>
            <div className="text-xs text-slate-400">
              <span className="text-amber-400">{item.department}</span> &bull; {item.location} ({item.employmentType})
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'experience',
      header: 'Experience',
      render: (item) => (
        <span className="text-xs text-slate-300 font-mono">{item.experience || 'Standard'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => <ContentStatusBadge status={item.status} />,
    },
    {
      key: 'featured',
      header: 'Priority',
      render: (item) => (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-medium ${
            item.featured
              ? 'bg-amber-950/60 text-amber-300 border border-amber-800/60'
              : 'bg-slate-800 text-slate-400'
          }`}
        >
          {item.featured ? 'Featured' : 'Standard'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      render: (item) => (
        <div className="flex items-center justify-end gap-2">
          {canManageOpenings && (
            <>
              <Link
                href={`/admin/careers/${item._id}/edit`}
                className="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-slate-800/80 transition-colors"
                title="Edit Position"
              >
                <Edit3 className="w-4 h-4" />
              </Link>
              <button
                onClick={() => setDeletingItem(item)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                title="Delete Position"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  const applicationColumns: Column<CareerApplicationListItem>[] = [
    {
      key: 'fullName',
      header: 'Candidate',
      render: (item) => (
        <div>
          <div className="font-medium text-slate-100">{item.fullName}</div>
          <div className="text-xs text-slate-400 font-mono">
            {item.applicationRef} &bull; {item.email}
          </div>
        </div>
      ),
    },
    {
      key: 'jobTitleSnapshot',
      header: 'Applied Job',
      render: (item) => (
        <span className="text-xs text-slate-200">{item.jobTitleSnapshot}</span>
      ),
    },
    {
      key: 'createdAt',
      header: 'Submitted',
      render: (item) => (
        <span className="text-xs text-slate-400 font-mono">
          {new Date(item.createdAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Stage',
      render: (item) => (
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border ${APP_STATUS_BADGE[item.status]}`}
          >
            {item.status.replace(/_/g, ' ')}
          </span>
          {item.archived && (
            <span className="text-[10px] font-mono text-slate-500">[Archived]</span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Review',
      className: 'text-right',
      render: (item) => (
        <div className="flex items-center justify-end">
          <Link
            href={`/admin/careers/applications/${item._id}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800 border border-slate-700 text-slate-200 hover:border-amber-500 hover:text-amber-300 transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            Review
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Careers & Recruitment Management"
        description="Manage published job openings and review confidential candidate applications."
        actionHref={canManageOpenings && activeTab === 'openings' ? '/admin/careers/new' : undefined}
        actionLabel={canManageOpenings && activeTab === 'openings' ? 'Post Opening' : undefined}
        actionIcon={Plus}
      />

      {/* Separated Section Switcher */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('openings')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
            activeTab === 'openings'
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
          }`}
        >
          <Briefcase className="w-4 h-4" />
          Job Openings
        </button>

        {canViewApplications && (
          <button
            type="button"
            onClick={() => setActiveTab('applications')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'applications'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            Applications
          </button>
        )}
      </div>

      {activeTab === 'openings' ? (
        <>
          {error && (
            <div className="p-4 rounded-lg bg-rose-950/40 border border-rose-800/80 text-rose-300 text-sm flex items-center gap-3">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <ContentFilters
            search={search}
            onSearchChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            status={status}
            onStatusChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            statusOptions={[
              { label: 'All Statuses', value: 'all' },
              { label: 'Published', value: 'published' },
              { label: 'Draft', value: 'draft' },
              { label: 'Closed', value: 'closed' },
              { label: 'Archived', value: 'archived' },
            ]}
            onReset={() => {
              setSearch('');
              setStatus('all');
              setPage(1);
            }}
          />

          <ContentTable
            columns={careerColumns}
            data={careers}
            loading={loading}
            emptyTitle="No open roles currently posted"
            emptyDescription="When no published openings exist, the public /careers page displays the direct institutional contact directive (kalkacomediaconsultancy@gmail.com)."
            page={page}
            totalPages={totalPages}
            total={total}
            onPageChange={(p) => setPage(p)}
          />
        </>
      ) : canViewApplications ? (
        <>
          {storageCleanupWarning && (
            <div className="p-4 rounded-lg bg-amber-950/40 border border-amber-700/70 text-amber-200 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span>
                  Application database record was deleted, but private resume file removal from object storage did not complete (`storageDeleted: false`). Check backend logs for object-key reconciliation.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStorageCleanupWarning(false)}
                className="text-amber-300 hover:underline flex-shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {appError && (
            <div className="p-4 rounded-lg bg-rose-950/40 border border-rose-800/80 text-rose-300 text-sm flex items-center gap-3">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{appError}</span>
            </div>
          )}

          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={appSearch}
                onChange={(e) => {
                  setAppSearch(e.target.value);
                  setAppPage(1);
                }}
                placeholder="Search name, email, or ref..."
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={appStatus}
              onChange={(e) => {
                setAppStatus(e.target.value);
                setAppPage(1);
              }}
              aria-label="Filter applications by status"
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Stages</option>
              <option value="RECEIVED">RECEIVED</option>
              <option value="UNDER_REVIEW">UNDER REVIEW</option>
              <option value="SHORTLISTED">SHORTLISTED</option>
              <option value="INTERVIEW_SCHEDULED">INTERVIEW SCHEDULED</option>
              <option value="SELECTED">SELECTED</option>
              <option value="REJECTED">REJECTED</option>
            </select>

            <select
              value={appCareerId}
              onChange={(e) => {
                setAppCareerId(e.target.value);
                setAppPage(1);
              }}
              aria-label="Filter applications by job opening"
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Job Openings</option>
              {careers.map((job) => (
                <option key={job._id} value={job._id}>
                  {job.title}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <select
                value={appArchived}
                onChange={(e) => {
                  setAppArchived(e.target.value as 'active' | 'archived' | 'all');
                  setAppPage(1);
                }}
                aria-label="Filter archived applications"
                className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="active">Active Only</option>
                <option value="archived">Archived Only</option>
                <option value="all">Active + Archived</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setAppSearch('');
                  setAppStatus('all');
                  setAppCareerId('all');
                  setAppArchived('active');
                  setAppPage(1);
                }}
                className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-amber-400"
                title="Reset application filters"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <ContentTable
            columns={applicationColumns}
            data={applications}
            loading={appLoading}
            emptyTitle="No matching candidate applications"
            emptyDescription="Submitted candidate dossiers will appear here once applications match your selected filters."
            page={appPage}
            totalPages={appTotalPages}
            total={appTotal}
            onPageChange={(p) => setAppPage(p)}
          />
        </>
      ) : null}

      {deletingItem && (
        <DeleteConfirmationModal
          isOpen={Boolean(deletingItem)}
          itemName={deletingItem.title}
          itemType="career opportunity"
          isDeleting={isDeleting}
          onConfirm={handleDelete}
          onClose={() => setDeletingItem(null)}
        />
      )}
    </div>
  );
}
