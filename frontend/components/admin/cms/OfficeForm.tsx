'use client';

import React, { useState } from 'react';
import { Building2, MapPin, AlertCircle, ExternalLink, Save } from 'lucide-react';
import { FormField } from './FormField';

export interface OfficeFormData {
  name: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  address: string;
  phone: string;
  email: string;
  businessHours: string;
  mapUrl: string;
  isHeadquarters: boolean;
  displayOrder: number;
  status: 'published' | 'draft' | 'archived';
}

export interface OfficeFormProps {
  initialData?: Partial<OfficeFormData>;
  isEditing?: boolean;
  onSubmit: (data: OfficeFormData) => Promise<void>;
  isSubmitting: boolean;
  error?: string | null;
}

export const OfficeForm: React.FC<OfficeFormProps> = ({
  initialData,
  isEditing = false,
  onSubmit,
  isSubmitting,
  error,
}) => {
  const [formData, setFormData] = useState<OfficeFormData>({
    name: initialData?.name || '',
    city: initialData?.city || '',
    state: initialData?.state || '',
    postalCode: initialData?.postalCode || '',
    country: initialData?.country || 'India',
    address: initialData?.address || '',
    phone: initialData?.phone || '',
    email: initialData?.email || '',
    businessHours: initialData?.businessHours || '',
    mapUrl: initialData?.mapUrl || '',
    isHeadquarters: initialData?.isHeadquarters || false,
    displayOrder: initialData?.displayOrder ?? 0,
    status: initialData?.status || 'draft',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const updateField = <K extends keyof OfficeFormData>(key: K, value: OfficeFormData[K]) => {
    setFormData((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'status' && value !== 'published') {
        next.isHeadquarters = false;
      }
      return next;
    });
    if (formErrors[key]) {
      setFormErrors((prev) => ({ ...prev, [key]: '' }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!formData.name.trim() || formData.name.trim().length < 2) {
      errors.name = 'Office name is required.';
    }
    if (!formData.city.trim() || formData.city.trim().length < 2) {
      errors.city = 'City is required.';
    }
    if (!formData.country.trim()) {
      errors.country = 'Country is required.';
    }
    if (!formData.address.trim() || formData.address.trim().length < 4) {
      errors.address = 'Approved address or locality line must be at least 4 characters.';
    }
    if (formData.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (formData.mapUrl.trim() && !/^https:\/\//i.test(formData.mapUrl.trim())) {
      errors.mapUrl = 'Map link must be a valid https:// URL.';
    }
    if (formData.isHeadquarters && formData.status !== 'published') {
      errors.isHeadquarters = 'Only published offices can be designated as primary headquarters.';
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    await onSubmit(formData);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <div className="space-y-1">
            <h4 className="font-semibold">Unable to save office location</h4>
            <p className="text-rose-300/90">{error}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 p-6 sm:p-8 rounded-xl bg-slate-900/70 border border-slate-800 shadow-xl space-y-6">
          <div className="flex items-center gap-2 border-b border-slate-800 pb-4">
            <Building2 className="w-4 h-4 text-amber-400" />
            <h3 className="font-serif font-bold text-lg text-white">
              Approved Office Location Details
            </h3>
          </div>

          <FormField label="Office / Bureau Title" required error={formErrors.name}>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="e.g. Kalka Co. Strategic Bureau — Faridabad"
              className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="City" required error={formErrors.city}>
              <input
                type="text"
                value={formData.city}
                onChange={(e) => updateField('city', e.target.value)}
                placeholder="Faridabad"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <FormField label="State / Region (Optional)">
              <input
                type="text"
                value={formData.state}
                onChange={(e) => updateField('state', e.target.value)}
                placeholder="Haryana"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Postal Code (Optional)">
              <input
                type="text"
                value={formData.postalCode}
                onChange={(e) => updateField('postalCode', e.target.value)}
                placeholder="121003"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <FormField label="Country" required error={formErrors.country}>
              <input
                type="text"
                value={formData.country}
                onChange={(e) => updateField('country', e.target.value)}
                placeholder="India"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>
          </div>

          <FormField
            label="Approved Locality / Address Line"
            required
            error={formErrors.address}
            description="Only publish verified locality details approved by the client (do not guess unverified street suites)."
          >
            <input
              type="text"
              value={formData.address}
              onChange={(e) => updateField('address', e.target.value)}
              placeholder="Faridabad, Haryana 121003"
              className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Office Telephone (Optional)">
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                placeholder="+91 87450 01570"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <FormField label="Office Contact Email (Optional)" error={formErrors.email}>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => updateField('email', e.target.value)}
                placeholder="kalkacomediaconsultancy@gmail.com"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Office Business Hours (Optional)">
              <input
                type="text"
                value={formData.businessHours}
                onChange={(e) => updateField('businessHours', e.target.value)}
                placeholder="09:30 AM – 06:30 PM IST"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <FormField
              label="Verified External Map Link (Optional)"
              error={formErrors.mapUrl}
              description="Direct Google Maps / OpenStreetMap https:// link (zero-cost navigation link)."
            >
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type="url"
                  value={formData.mapUrl}
                  onChange={(e) => updateField('mapUrl', e.target.value)}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                />
              </div>
            </FormField>
          </div>
        </div>

        <div className="lg:col-span-4 p-6 rounded-xl bg-slate-900/70 border border-slate-800 shadow-xl space-y-5">
          <h4 className="font-serif font-bold text-white text-base border-b border-slate-800 pb-3">
            Publication &amp; Designation
          </h4>

          <FormField label="Publication Status">
            <select
              value={formData.status}
              onChange={(e) =>
                updateField('status', e.target.value as 'published' | 'draft' | 'archived')
              }
              className="w-full px-3.5 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50"
            >
              <option value="draft">Draft (Hidden from /contact)</option>
              <option value="published">Published (Visible on /contact)</option>
              <option value="archived">Archived (Retired &amp; Hidden)</option>
            </select>
          </FormField>

          <FormField label="Display Order">
            <input
              type="number"
              min={0}
              max={9999}
              value={formData.displayOrder}
              onChange={(e) => updateField('displayOrder', Number(e.target.value) || 0)}
              className="w-full px-3.5 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-amber-500/50"
            />
          </FormField>

          <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.isHeadquarters}
                disabled={formData.status !== 'published'}
                onChange={(e) => updateField('isHeadquarters', e.target.checked)}
                className="mt-0.5 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-amber-500/40 disabled:opacity-50"
              />
              <span>
                <span className="font-semibold block">Designate as Primary Headquarters</span>
                <span className="text-[11px] text-slate-400">
                  Requires Published status. Assigning this automatically clears primary status on any other office.
                </span>
              </span>
            </label>
            {formErrors.isHeadquarters && (
              <p className="text-xs text-rose-400">{formErrors.isHeadquarters}</p>
            )}
          </div>

          {formData.mapUrl && /^https:\/\//i.test(formData.mapUrl) && (
            <a
              href={formData.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-amber-300 hover:underline font-mono"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Test External Map Link
            </a>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{isSubmitting ? 'Saving...' : isEditing ? 'Save Office Changes' : 'Create Office Location'}</span>
          </button>
        </div>
      </div>
    </form>
  );
};
