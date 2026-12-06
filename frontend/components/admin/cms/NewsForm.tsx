'use client';

import React, { useState } from 'react';
import { Newspaper, Globe, AlertCircle, Eye, Edit3 } from 'lucide-react';
import { FormField } from './FormField';
import { SlugField } from './SlugField';
import { PublishControls } from './PublishControls';
import { MediaSelectorField } from '../media/MediaSelectorField';
import { SafeMarkdown } from '@/components/editorial/SafeMarkdown';

export interface NewsFormData {
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: string;
  source: string;
  externalUrl: string;
  coverImage?: string;
  featured: boolean;
  publishedAt: string;
  status: 'published' | 'draft' | 'archived';
}

export interface NewsFormProps {
  initialData?: Partial<NewsFormData>;
  isEditing?: boolean;
  onSubmit: (data: NewsFormData, action: 'draft' | 'publish') => Promise<void>;
  isSubmitting: boolean;
  error?: string | null;
}

const NEWS_CATEGORIES = [
  'Company Announcement',
  'Practice Milestone',
  'Leadership Update',
  'Client Advisory',
  'Institutional Release',
];

function toDateTimeLocalValue(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const offsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

export const NewsForm: React.FC<NewsFormProps> = ({
  initialData,
  isEditing = false,
  onSubmit,
  isSubmitting,
  error,
}) => {
  const [formData, setFormData] = useState<NewsFormData>({
    title: initialData?.title || '',
    slug: initialData?.slug || '',
    summary: initialData?.summary || '',
    content: initialData?.content || '',
    category: initialData?.category || 'Company Announcement',
    source: initialData?.source || '',
    externalUrl: initialData?.externalUrl || '',
    coverImage: initialData?.coverImage || '',
    featured: initialData?.featured || false,
    publishedAt: toDateTimeLocalValue(initialData?.publishedAt),
    status: initialData?.status || 'draft',
  });

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [previewMarkdown, setPreviewMarkdown] = useState(false);

  const handleFieldChange = <K extends keyof NewsFormData>(field: K, value: NewsFormData[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setHasUnsavedChanges(true);
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    if (!formData.title.trim() || formData.title.trim().length < 3) {
      errors.title = 'Headline must be at least 3 characters.';
    }
    if (!formData.slug.trim()) {
      errors.slug = 'URL slug is required.';
    }
    if (!formData.category.trim()) {
      errors.category = 'Category is required.';
    }
    if (!formData.summary.trim() || formData.summary.trim().length < 10) {
      errors.summary = 'Summary must be at least 10 characters.';
    }
    if (!formData.content.trim() || formData.content.trim().length < 10) {
      errors.content = 'News dispatch content must be at least 10 characters.';
    }
    if (formData.externalUrl.trim() && !/^https?:\/\//i.test(formData.externalUrl.trim())) {
      errors.externalUrl = 'External reference link must start with http:// or https://.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleFormAction = async (action: 'draft' | 'publish') => {
    if (!validate()) return;
    const payload: NewsFormData = {
      ...formData,
      publishedAt: formData.publishedAt ? new Date(formData.publishedAt).toISOString() : '',
    };
    await onSubmit(payload, action);
    setHasUnsavedChanges(false);
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-3">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <div className="space-y-1">
            <h4 className="font-semibold">Unable to save news announcement</h4>
            <p className="text-rose-300/90">{error}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="p-6 sm:p-8 rounded-xl bg-slate-900/70 border border-slate-800 shadow-xl space-y-6">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-4">
              <Newspaper className="w-4 h-4 text-amber-400" />
              <h3 className="font-serif font-bold text-lg text-white">
                Official Announcement Details
              </h3>
            </div>

            <FormField label="Announcement Title" required error={formErrors.title}>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => handleFieldChange('title', e.target.value)}
                placeholder="e.g. Kalka Co. Expands Public Affairs Advisory Desk"
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <SlugField
              slug={formData.slug}
              onChange={(val) => handleFieldChange('slug', val)}
              sourceValue={formData.title}
              isExistingItem={isEditing}
              error={formErrors.slug}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Announcement Category" required error={formErrors.category}>
                <select
                  value={formData.category}
                  onChange={(e) => handleFieldChange('category', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500/50"
                >
                  {NEWS_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField
                label="Attribution / Source (Optional)"
                description="e.g. Kalka Co. Communications Desk"
              >
                <input
                  type="text"
                  value={formData.source}
                  onChange={(e) => handleFieldChange('source', e.target.value)}
                  placeholder="Kalka Co. Newsroom"
                  className="w-full px-3.5 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                />
              </FormField>
            </div>

            <FormField label="Executive Summary" required error={formErrors.summary}>
              <textarea
                rows={3}
                value={formData.summary}
                onChange={(e) => handleFieldChange('summary', e.target.value)}
                placeholder="Concise summary displayed on the public /news page..."
                className="w-full px-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">
                  Full Dispatch Content (Safe Markdown Supported){' '}
                  <span className="text-rose-400">*</span>
                </label>
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewMarkdown(false)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      !previewMarkdown ? 'bg-slate-800 text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    <Edit3 className="w-3 h-3" />
                    Write
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMarkdown(true)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md ${
                      previewMarkdown ? 'bg-slate-800 text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    Preview
                  </button>
                </div>
              </div>

              {previewMarkdown ? (
                <div className="min-h-[220px] p-4 rounded-lg bg-white text-slate-800 border border-slate-800 text-sm">
                  {formData.content.trim() ? (
                    <SafeMarkdown content={formData.content} />
                  ) : (
                    <p className="text-slate-400 text-xs italic">Nothing written yet to preview.</p>
                  )}
                </div>
              ) : (
                <textarea
                  rows={8}
                  value={formData.content}
                  onChange={(e) => handleFieldChange('content', e.target.value)}
                  placeholder="Write the official company announcement using safe Markdown headings, bullets, and links..."
                  className="w-full px-4 py-3 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                />
              )}
              {formErrors.content && <p className="text-xs text-rose-400">{formErrors.content}</p>}
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-5">
              <MediaSelectorField
                label="Announcement Cover Image (Optional)"
                value={formData.coverImage || ''}
                onChange={(url) => handleFieldChange('coverImage', url)}
                defaultCategory="general"
                description="Choose an approved image from the Media Library or keep an existing local /assets/ image path."
              />

              <FormField
                label="External Release Link (Optional)"
                error={formErrors.externalUrl}
                description="Must be a verified https:// URL if linking externally."
              >
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    type="url"
                    value={formData.externalUrl}
                    onChange={(e) => handleFieldChange('externalUrl', e.target.value)}
                    placeholder="https://..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950/90 border border-slate-800 rounded-lg text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                  />
                </div>
              </FormField>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-6">
          <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 shadow-xl space-y-5">
            <h4 className="text-xs font-mono uppercase tracking-wider text-amber-400 border-b border-slate-800 pb-3">
              Publication Settings
            </h4>

            <div className="flex items-center justify-between gap-3 py-1">
              <div>
                <p className="text-xs font-semibold text-white">Featured Announcement</p>
                <p className="text-[11px] text-slate-400">Highlight in newsroom priority slots</p>
              </div>
              <input
                type="checkbox"
                checked={formData.featured}
                onChange={(e) => handleFieldChange('featured', e.target.checked)}
                aria-label="Featured Announcement"
                className="w-4 h-4 accent-amber-500 rounded"
              />
            </div>

            <FormField
              label="Publish Date / Schedule (Optional)"
              description="Leave empty to publish immediately upon publishing, or pick a future timestamp to schedule."
            >
              <input
                type="datetime-local"
                value={formData.publishedAt}
                onChange={(e) => handleFieldChange('publishedAt', e.target.value)}
                className="w-full px-3 py-2 bg-slate-950/90 border border-slate-800 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-amber-500/50"
              />
            </FormField>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-400 font-mono">Current Status</span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-200 font-mono uppercase text-[10px]">
                {formData.status}
              </span>
            </div>
          </div>
        </div>
      </div>

      <PublishControls
        currentStatus={formData.status}
        isSubmitting={isSubmitting}
        hasUnsavedChanges={hasUnsavedChanges}
        backHref="/admin/news"
        publishPermission="news:publish"
        onSaveDraft={() => handleFormAction('draft')}
        onPublish={() => handleFormAction('publish')}
      />
    </div>
  );
};
