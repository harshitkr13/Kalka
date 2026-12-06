'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Image as ImageIcon,
  FolderOpen,
  Upload,
  X,
  Search,
  Loader2,
  Check,
  AlertCircle,
} from 'lucide-react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import {
  MediaAssetCategory,
  MediaAssetItem,
  MediaStorageStatusSummary,
  fetchMediaAssets,
  formatMediaFileSize,
} from '@/lib/api/mediaAssets';
import { sanitizePublicMediaSrc } from '@/lib/api/publicContent';
import { MEDIA_CATEGORY_OPTIONS, MediaUploadModal } from './MediaUploadModal';

interface MediaSelectorFieldProps {
  label?: string;
  value: string;
  onChange: (newValue: string) => void;
  defaultCategory?: MediaAssetCategory;
  placeholder?: string;
  description?: string;
  allowManualInput?: boolean;
}

export const MediaSelectorField: React.FC<MediaSelectorFieldProps> = ({
  label,
  value,
  onChange,
  defaultCategory = 'general',
  placeholder = '/assets/... or https://res.cloudinary.com/...',
  description = 'Choose from the Cloudinary Media Library, upload a new image, or retain an existing /assets/ path.',
  allowManualInput = true,
}) => {
  const { hasPermission } = useAdminAuth();
  const canBrowseMedia = hasPermission('media:view');
  const canUploadMedia = hasPermission('media:upload');

  const [browserOpen, setBrowserOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [storageStatus, setStorageStatus] = useState<MediaStorageStatusSummary | null>(null);

  const loadSelectableAssets = useCallback(async () => {
    if (!canBrowseMedia) return;
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetchMediaAssets({
        selectableOnly: true,
        page,
        limit: 24,
        search: search.trim() || undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
      });
      if (res.success && Array.isArray(res.data)) {
        setAssets(res.data);
        setTotalPages(Math.max(1, res.meta?.totalPages || 1));
        if (res.meta?.storage) {
          setStorageStatus(res.meta.storage);
        }
      } else {
        setFetchError(res.error || 'Unable to load Media Library assets.');
      }
    } catch {
      setFetchError('Network error fetching media assets.');
    } finally {
      setLoading(false);
    }
  }, [canBrowseMedia, page, search, categoryFilter]);

  useEffect(() => {
    if (browserOpen || uploadOpen) {
      loadSelectableAssets();
    }
  }, [browserOpen, uploadOpen, loadSelectableAssets]);

  const safePreview = sanitizePublicMediaSrc(value);

  return (
    <div className="space-y-2.5">
      {label && (
        <label className="block text-xs font-semibold uppercase font-mono text-slate-300">
          {label}
        </label>
      )}

      {allowManualInput && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500/50 font-mono"
          />
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              title="Clear image reference"
              className="p-2 rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-rose-400 hover:border-rose-900/50 transition-colors shrink-0"
              aria-label="Clear image reference"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {canBrowseMedia && (
          <button
            type="button"
            onClick={() => setBrowserOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            Browse Media Library
          </button>
        )}

        {canUploadMedia && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[11px] font-semibold text-amber-300 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload New Image
          </button>
        )}
      </div>

      {safePreview && (
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
          <div className="w-16 h-12 rounded bg-slate-900 border border-slate-800 overflow-hidden flex items-center justify-center shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={safePreview} alt="Selected preview" className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-slate-300 font-medium truncate">Active image reference</p>
            <p className="text-[10px] font-mono text-slate-500 truncate">{safePreview}</p>
          </div>
        </div>
      )}

      {description && <p className="text-[11px] text-slate-500">{description}</p>}

      {/* Media Library Picker Modal */}
      {browserOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Select Media Asset"
        >
          <div className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-serif font-bold text-white">Select Image from Media Library</h3>
                <p className="text-[11px] text-slate-400">
                  Only active, verified images are selectable. Assets pending deletion are hidden.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {canUploadMedia && (
                  <button
                    type="button"
                    onClick={() => setUploadOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBrowserOpen(false)}
                  className="text-slate-400 hover:text-white p-1"
                  aria-label="Close selector"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search by title, filename, tag..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {MEDIA_CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {fetchError && (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{fetchError}</span>
              </div>
            )}

            <div className="flex-1 overflow-y-auto min-h-[220px]">
              {loading ? (
                <div className="h-48 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  Loading Media Library...
                </div>
              ) : assets.length === 0 ? (
                <div className="h-48 flex flex-col items-center justify-center text-center border border-dashed border-slate-800 rounded-xl p-6">
                  <ImageIcon className="w-7 h-7 text-slate-600 mb-2" />
                  <p className="text-xs font-semibold text-slate-300">No active media assets found</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Upload an image or adjust your search filter.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {assets.map((asset) => {
                    const url = asset.secureUrl || '';
                    const isSelected = Boolean(url && value === url);
                    return (
                      <button
                        key={asset._id}
                        type="button"
                        onClick={() => {
                          if (url) {
                            onChange(url);
                            setBrowserOpen(false);
                          }
                        }}
                        className={`text-left rounded-xl border overflow-hidden bg-slate-950 transition-all ${
                          isSelected
                            ? 'border-amber-400 ring-1 ring-amber-400'
                            : 'border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        <div className="aspect-[16/10] bg-slate-900 relative overflow-hidden">
                          {url ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={url}
                              alt={asset.altText || asset.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-600">
                              <ImageIcon className="w-5 h-5" />
                            </div>
                          )}
                          {isSelected && (
                            <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="p-2.5 space-y-1">
                          <p className="text-[11px] font-semibold text-white truncate">{asset.title}</p>
                          <p className="text-[10px] font-mono text-slate-500 truncate">
                            {asset.width}×{asset.height} • {formatMediaFileSize(asset.bytes)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs text-slate-400">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono text-[11px]">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Upload Modal */}
      <MediaUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        defaultCategory={defaultCategory}
        storageStatus={storageStatus}
        onUploaded={(asset) => {
          setUploadOpen(false);
          if (asset.secureUrl) {
            onChange(asset.secureUrl);
          }
          setBrowserOpen(false);
        }}
      />
    </div>
  );
};
