'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { OfficeForm, OfficeFormData } from '@/components/admin/cms/OfficeForm';
import { createAdminItem } from '@/lib/api/adminCms';
import { AdminOfficeItem } from '@/lib/api/adminOperations';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

export default function NewAdminOfficePage() {
  const router = useRouter();
  const { hasPermission } = useAdminAuth();
  const canManage = hasPermission('offices:manage');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canManage) {
    return (
      <div className="p-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm">
        Access Denied: Creating office locations requires <code>offices:manage</code> permission.
      </div>
    );
  }

  const handleSubmit = async (data: OfficeFormData) => {
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await createAdminItem<AdminOfficeItem>('offices', data);
      if (res.success) {
        router.push('/admin/offices');
      } else {
        setError(res.error || 'Failed to create office location.');
      }
    } catch {
      setError('A network error occurred while saving office location.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Add Office Location"
        description="Register a verified Kalka Co. office or communications bureau."
        backHref="/admin/offices"
        backLabel="Back to Office Locations"
      />
      <OfficeForm onSubmit={handleSubmit} isSubmitting={isSubmitting} error={error} />
    </div>
  );
}
