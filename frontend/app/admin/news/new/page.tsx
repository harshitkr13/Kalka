'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { NewsForm, NewsFormData } from '@/components/admin/cms/NewsForm';
import { createAdminItem } from '@/lib/api/adminCms';
import { AdminNewsItem } from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function NewAdminNewsPage() {
  const router = useRouter();
  const { hasPermission } = useAdminAuth();
  const canManage = hasPermission('news:manage');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canManage) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Creating company news requires <code>news:manage</code> permission.
      </div>
    );
  }

  const handleSubmit = async (data: NewsFormData, action: 'draft' | 'publish') => {
    setIsSubmitting(true);
    setError(null);
    try {
      const payload = {
        ...data,
        status: action === 'publish' ? 'published' : data.status === 'archived' ? 'archived' : 'draft',
        coverImage: data.coverImage?.trim() || undefined,
        source: data.source.trim() || undefined,
        externalUrl: data.externalUrl.trim() || undefined,
        publishedAt: data.publishedAt || undefined,
      };
      const res = await createAdminItem<AdminNewsItem>('news', payload);
      if (res.success) {
        router.push('/admin/news');
      } else {
        setError(res.error || 'Failed to create news announcement.');
      }
    } catch {
      setError('A network error occurred while saving the announcement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="New Company Announcement"
        description="Draft or publish an official institutional news update to /news."
        backHref="/admin/news"
        backLabel="Back to Company News"
      />
      <NewsForm onSubmit={handleSubmit} isSubmitting={isSubmitting} error={error} />
    </div>
  );
}
