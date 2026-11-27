'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Edit3, Trash2, Plus, AlertCircle, MapPin, ShieldCheck } from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { ContentFilters } from '@/components/admin/cms/ContentFilters';
import { ContentTable, Column } from '@/components/admin/cms/ContentTable';
import { ContentStatusBadge } from '@/components/admin/cms/ContentStatusBadge';
import { DeleteConfirmationModal } from '@/components/admin/cms/DeleteConfirmationModal';
import { fetchAdminList, deleteAdminItem } from '@/lib/api/adminCms';
import { AdminOfficeItem } from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function AdminOfficesPage() {
  const { hasPermission } = useAdminAuth();
  const canView = hasPermission('offices:view');
  const canManage = hasPermission('offices:manage');

  const [offices, setOffices] = useState<AdminOfficeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [deletingItem, setDeletingItem] = useState<AdminOfficeItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadOffices = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminList<AdminOfficeItem>('offices', {
        page,
        limit: 15,
        search: search.trim() || undefined,
        status: status !== 'all' ? status : undefined,
      });

      if (res.success && Array.isArray(res.data)) {
        setOffices(res.data);
        const meta = (res as unknown as { meta?: { total: number; totalPages: number } }).meta;
        if (meta) {
          setTotal(meta.total);
          setTotalPages(Math.max(1, meta.totalPages));
        } else {
          setTotal(res.data.length);
          setTotalPages(1);
        }
      } else {
        setError(res.error || 'Failed to load office locations.');
      }
    } catch {
      setError('A network error occurred while retrieving office locations.');
    } finally {
      setLoading(false);
    }
  }, [canView, page, search, status]);

  useEffect(() => {
    loadOffices();
  }, [loadOffices]);

  const handleDelete = async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      const res = await deleteAdminItem('offices', deletingItem._id);
      if (res.success) {
        setDeletingItem(null);
        await loadOffices();
      } else {
        setError(res.error || 'Failed to remove office location.');
        setDeletingItem(null);
      }
    } catch {
      setError('Network error while deleting office location.');
      setDeletingItem(null);
    } finally {
      setIsDeleting(false);
    }
  };

  if (!canView) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Office administration requires the <code>offices:view</code> permission.
      </div>
    );
  }

  const columns: Column<AdminOfficeItem>[] = [
    {
      key: 'office',
      header: 'Office / Bureau',
      render: (item) => (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-serif font-semibold text-white text-sm">{item.name}</span>
            {item.isHeadquarters && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                <ShieldCheck className="w-3 h-3" />
                Primary HQ
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            {item.address} ({item.city}
            {item.state ? `, ${item.state}` : ''}, {item.country})
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Direct Contact',
      render: (item) => (
        <div className="text-xs font-mono text-slate-300 space-y-0.5">
          <div>{item.phone || '—'}</div>
          <div className="text-[11px] text-slate-500">{item.email || ''}</div>
        </div>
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
          {item.mapUrl && (
            <a
              href={item.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open external map link"
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-amber-300 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5" />
            </a>
          )}
          {canManage && (
            <>
              <Link
                href={`/admin/offices/${item._id}/edit`}
                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
                title="Edit office"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setDeletingItem(item)}
                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 transition-colors"
                title="Delete office"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Office Locations"
        description="Manage approved firm locations displayed on the public /contact desk (unpublished and archived offices stay hidden)."
        actionHref={canManage ? '/admin/offices/new' : undefined}
        actionLabel={canManage ? 'Add Office Location' : undefined}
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
        data={offices}
        loading={loading}
        emptyTitle="No offices found"
        emptyDescription="No office locations configured yet."
        page={page}
        totalPages={totalPages}
        total={total}
        onPageChange={setPage}
      />

      <DeleteConfirmationModal
        isOpen={Boolean(deletingItem)}
        itemName={deletingItem?.name || ''}
        itemType="Office Location"
        isDeleting={isDeleting}
        onConfirm={handleDelete}
        onClose={() => setDeletingItem(null)}
      />
    </div>
  );
}
