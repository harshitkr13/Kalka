'use client';

import React, { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { NewsForm, NewsFormData } from '@/components/admin/cms/NewsForm';
import { fetchAdminItem, updateAdminItem } from '@/lib/api/adminCms';
import { AdminNewsItem } from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function EditAdminNewsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { hasPermission } = useAdminAuth();
  const canManage = hasPermission('news:manage');

  const [initialItem, setInitialItem] = useState<AdminNewsItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      if (!canManage) {
        setLoading(false);
        return;
      }
      try {
        const res = await fetchAdminItem<AdminNewsItem>('news', id);
        if (res.success && res.data) {
          setInitialItem(res.data);
        } else {
          setLoadError(res.error || 'News announcement not found.');
        }
      } catch {
        setLoadError('Network error while retrieving news announcement.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [canManage, id]);

  if (!canManage) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Editing company news requires <code>news:manage</code> permission.
      </div>
    );
  }

  const handleSubmit = async (data: NewsFormData, action: 'draft' | 'publish') => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const payload = {
        ...data,
        status: action === 'publish' ? 'published' : data.status === 'archived' ? 'archived' : 'draft',
        coverImage: data.coverImage?.trim() ?? '',
        source: data.source.trim(),
        externalUrl: data.externalUrl.trim(),
        publishedAt: data.publishedAt || undefined,
      };
      const res = await updateAdminItem<AdminNewsItem>('news', id, payload);
      if (res.success) {
        router.push('/admin/news');
      } else {
        setSubmitError(res.error || 'Failed to save announcement changes.');
      }
    } catch {
      setSubmitError('Network error occurred while updating news announcement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Edit Announcement"
        description={initialItem ? initialItem.title : 'Update institutional news entry.'}
        backHref="/admin/news"
        backLabel="Back to Company News"
      />

      {loading ? (
        <div className="p-12 text-center text-xs font-mono text-slate-400">Loading announcement...</div>
      ) : loadError || !initialItem ? (
        <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError || 'News announcement unavailable.'}</span>
        </div>
      ) : (
        <NewsForm
          initialData={initialItem}
          isEditing
          onSubmit={handleSubmit}
          isSubmitting={isSubmitting}
          error={submitError}
        />
      )}
    </div>
  );
}
