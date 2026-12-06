'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Edit3, ExternalLink, Trash2, Plus, AlertCircle, Star } from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { ContentFilters } from '@/components/admin/cms/ContentFilters';
import { ContentTable, Column } from '@/components/admin/cms/ContentTable';
import { ContentStatusBadge } from '@/components/admin/cms/ContentStatusBadge';
import { DeleteConfirmationModal } from '@/components/admin/cms/DeleteConfirmationModal';
import { fetchAdminList, deleteAdminItem } from '@/lib/api/adminCms';
import { AdminNewsItem } from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function AdminNewsPage() {
  const { hasPermission } = useAdminAuth();
  const canViewNews = hasPermission('news:view');
  const canManageNews = hasPermission('news:manage');
  const canPublishNews = hasPermission('news:publish');

  const [newsItems, setNewsItems] = useState<AdminNewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [deletingItem, setDeletingItem] = useState<AdminNewsItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadNews = useCallback(async () => {
    if (!canViewNews) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminList<AdminNewsItem>('news', {
        page,
        limit: 15,
        search: search.trim() || undefined,
        status: status !== 'all' ? status : undefined,
      });

      if (res.success && Array.isArray(res.data)) {
        setNewsItems(res.data);
        const meta = (res as unknown as { meta?: { total: number; totalPages: number } }).meta;
        if (meta) {
          setTotal(meta.total);
          setTotalPages(Math.max(1, meta.totalPages));
        } else {
          setTotal(res.data.length);
          setTotalPages(1);
        }
      } else {
        setError(res.error || 'Failed to load company news announcements.');
      }
    } catch {
      setError('A network error occurred while retrieving company news.');
    } finally {
      setLoading(false);
    }
  }, [canViewNews, page, search, status]);

  useEffect(() => {
    loadNews();
  }, [loadNews]);

  const handleDelete = async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      const res = await deleteAdminItem('news', deletingItem._id);
      if (res.success) {
        setDeletingItem(null);
        await loadNews();
      } else {
        setError(res.error || 'Failed to delete news announcement.');
        setDeletingItem(null);
      }
    } catch {
      setError('Network error occurred while deleting news announcement.');
      setDeletingItem(null);
    } finally {
      setIsDeleting(false);
    }
  };

  if (!canViewNews) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Viewing Company News requires the <code>news:view</code> permission.
      </div>
    );
  }

  const columns: Column<AdminNewsItem>[] = [
    {
      key: 'headline',
      header: 'Announcement Headline',
      render: (item) => {
        const isScheduled =
          item.status === 'published' &&
          item.publishedAt &&
          new Date(item.publishedAt).getTime() > Date.now();
        return (
          <div className="space-y-1 max-w-md">
            <div className="flex items-center gap-2">
              <span className="font-serif font-semibold text-white text-sm line-clamp-1">
                {item.title}
              </span>
              {item.featured && (
                <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
              <span>{item.category}</span>
              {isScheduled && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[10px]">
                  Scheduled
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'publishedAt',
      header: 'Publish Date',
      render: (item) => (
        <span className="text-xs font-mono text-slate-300">
          {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString('en-GB') : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => <ContentStatusBadge status={item.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      render: (item) => (
        <div className="flex items-center justify-end gap-2">
          {item.externalUrl && (
            <a
              href={item.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open external release link"
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-amber-300 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {canManageNews && (
            <Link
              href={`/admin/news/${item._id}/edit`}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
              title="Edit announcement"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </Link>
          )}
          {canPublishNews && (
            <button
              type="button"
              onClick={() => setDeletingItem(item)}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 transition-colors"
              title="Delete announcement"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Company News & Announcements"
        description="Manage official Kalka Co. institutional announcements published to /news (separate from external press Media Mentions)."
        actionHref={canManageNews ? '/admin/news/new' : undefined}
        actionLabel={canManageNews ? 'New Announcement' : undefined}
        actionIcon={Plus}
      />

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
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
      />

      <ContentTable
        columns={columns}
        data={newsItems}
        loading={loading}
        emptyTitle="No announcements found"
        emptyDescription="No official news announcements match the current filter."
        page={page}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      <DeleteConfirmationModal
        isOpen={Boolean(deletingItem)}
        itemName={deletingItem?.title || ''}
        itemType="News Announcement"
        isDeleting={isDeleting}
        onConfirm={handleDelete}
        onClose={() => setDeletingItem(null)}
      />
    </div>
  );
}
