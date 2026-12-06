'use client';

import React, { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { OfficeForm, OfficeFormData } from '@/components/admin/cms/OfficeForm';
import { fetchAdminItem, updateAdminItem } from '@/lib/api/adminCms';
import { AdminOfficeItem } from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function EditAdminOfficePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { hasPermission } = useAdminAuth();
  const canManage = hasPermission('offices:manage');

  const [initialItem, setInitialItem] = useState<AdminOfficeItem | null>(null);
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
        const res = await fetchAdminItem<AdminOfficeItem>('offices', id);
        if (res.success && res.data) {
          setInitialItem(res.data);
        } else {
          setLoadError(res.error || 'Office record not found.');
        }
      } catch {
        setLoadError('Network error while retrieving office location.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [canManage, id]);

  if (!canManage) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Editing office locations requires <code>offices:manage</code> permission.
      </div>
    );
  }

  const handleSubmit = async (data: OfficeFormData) => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const res = await updateAdminItem<AdminOfficeItem>('offices', id, data);
      if (res.success) {
        router.push('/admin/offices');
      } else {
        setSubmitError(res.error || 'Failed to update office location.');
      }
    } catch {
      setSubmitError('Network error occurred while updating office location.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Edit Office Location"
        description={initialItem ? initialItem.name : 'Update office contact and publication state.'}
        backHref="/admin/offices"
        backLabel="Back to Office Locations"
      />

      {loading ? (
        <div className="p-12 text-center text-xs font-mono text-slate-400">Loading office record...</div>
      ) : loadError || !initialItem ? (
        <div className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError || 'Office location unavailable.'}</span>
        </div>
      ) : (
        <OfficeForm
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
