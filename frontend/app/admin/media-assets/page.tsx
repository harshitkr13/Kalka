'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Image as ImageIcon,
  Plus,
  Trash2,
  Copy,
  Check,
  X,
  Upload,
  Eye,
  Edit3,
  RefreshCw,
  AlertCircle,
  Loader2,
  ShieldAlert,
  Link2,
} from 'lucide-react';
import { CMSPageHeader } from '@/components/admin/cms/CMSPageHeader';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import {
  fetchAdminList,
  createAdminItem,
  deleteAdminItem,
} from '@/lib/api/adminCms';
import {
  MediaAssetCategory,
  MediaAssetItem,
  MediaAssetLifecycleStatus,
  MediaAssetUsageResult,
  MediaStorageStatusSummary,
  deleteMediaAssetWithConflictCheck,
  fetchMediaAssetUsage,
  fetchMediaAssets,
  formatMediaFileSize,
  recoverStaleMediaUpload,
  retryDeleteMediaAsset,
  updateMediaAssetMetadata,
} from '@/lib/api/mediaAssets';
import { sanitizePublicMediaSrc } from '@/lib/api/publicContent';
import {
  MEDIA_CATEGORY_OPTIONS,
  MediaUploadModal,
} from '@/components/admin/media/MediaUploadModal';
import { MediaSelectorField } from '@/components/admin/media/MediaSelectorField';

interface GalleryItem {
  _id: string;
  title: string;
  caption?: string;
  imageUrl?: string;
  url?: string;
  altText?: string;
  category: string;
  status: string;
  createdAt: string;
}

type ActiveTab = 'library' | 'gallery';

const LIFECYCLE_BADGE: Record<
  MediaAssetLifecycleStatus,
  { label: string; classes: string }
> = {
  active: {
    label: 'Active',
    classes: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  uploading: {
    label: 'Uploading',
    classes: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  upload_failed: {
    label: 'Upload Failed',
    classes: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
  pending_deletion: {
    label: 'Pending Delete',
    classes: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  },
  deletion_failed: {
    label: 'Cleanup Failed',
    classes: 'bg-rose-600/20 text-rose-300 border-rose-500/40',
  },
};

export default function AdminMediaAssetsPage() {
  const { hasPermission } = useAdminAuth();
  const canViewMedia = hasPermission('media:view');
  const canUploadMedia = hasPermission('media:upload');
  const canManageMedia = hasPermission('media:manage');
  const canDeleteMedia = hasPermission('media:delete');
  const canEditContent = hasPermission('content:edit');
  const canPublishContent = hasPermission('content:publish');

  const [activeTab, setActiveTab] = useState<ActiveTab>(
    canViewMedia ? 'library' : 'gallery'
  );

  // --- Cloudinary Media Library State ---
  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] =
    useState<MediaStorageStatusSummary | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Metadata Edit Modal
  const [editingAsset, setEditingAsset] = useState<MediaAssetItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAltText, setEditAltText] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] =
    useState<MediaAssetCategory>('general');
  const [editTags, setEditTags] = useState('');
  const [savingMetadata, setSavingMetadata] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Usage Inspection Modal
  const [usageAsset, setUsageAsset] = useState<MediaAssetItem | null>(null);
  const [usageData, setUsageData] = useState<MediaAssetUsageResult | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  // Safe Delete Confirmation Modal
  const [deleteTargetAsset, setDeleteTargetAsset] =
    useState<MediaAssetItem | null>(null);
  const [deletingAsset, setDeletingAsset] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteConflictRefs, setDeleteConflictRefs] = useState<
    MediaAssetUsageResult['references']
  >([]);

  // --- Public Editorial Gallery State (Preserved Domain) ---
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [galleryCategory, setGalleryCategory] = useState('all');
  const [gallerySearch, setGallerySearch] = useState('');

  const [showGalleryCreate, setShowGalleryCreate] = useState(false);
  const [galTitle, setGalTitle] = useState('');
  const [galUrl, setGalUrl] = useState('');
  const [galAltText, setGalAltText] = useState('');
  const [galCaption, setGalCaption] = useState('');
  const [galCategory, setGalCategory] = useState('brand');
  const [galStatus, setGalStatus] = useState<'draft' | 'published'>('published');
  const [galCreating, setGalCreating] = useState(false);
  const [galCreateError, setGalCreateError] = useState<string | null>(null);

  const loadMediaLibrary = useCallback(async () => {
    if (!canViewMedia) {
      setLibraryLoading(false);
      return;
    }
    setLibraryLoading(true);
    setLibraryError(null);
    try {
      const res = await fetchMediaAssets({
        limit: 100,
        search: searchQuery.trim() || undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        lifecycleStatus: statusFilter !== 'all' ? statusFilter : undefined,
        format: formatFilter !== 'all' ? formatFilter : undefined,
      });
      if (res.success && Array.isArray(res.data)) {
        setAssets(res.data);
        if (res.meta?.storage) {
          setStorageStatus(res.meta.storage);
        }
      } else {
        setLibraryError(res.error || 'Failed to load Cloudinary media library.');
      }
    } catch {
      setLibraryError('Network error communicating with Media Library API.');
    } finally {
      setLibraryLoading(false);
    }
  }, [canViewMedia, searchQuery, categoryFilter, statusFilter, formatFilter]);

  const loadGalleryItems = useCallback(async () => {
    setGalleryLoading(true);
    setGalleryError(null);
    try {
      const res = await fetchAdminList<GalleryItem>('gallery', {
        limit: 100,
        category: galleryCategory !== 'all' ? galleryCategory : undefined,
        search: gallerySearch.trim() || undefined,
      });
      if (res.success && res.data) {
        setGalleryItems(res.data);
      } else {
        setGalleryError(res.error || 'Failed to load public gallery registry.');
      }
    } catch {
      setGalleryError('Network error loading gallery items.');
    } finally {
      setGalleryLoading(false);
    }
  }, [galleryCategory, gallerySearch]);

  useEffect(() => {
    if (activeTab === 'library') {
      loadMediaLibrary();
    } else {
      loadGalleryItems();
    }
  }, [activeTab, loadMediaLibrary, loadGalleryItems]);

  const handleCopyUrl = (key: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const openEditModal = (asset: MediaAssetItem) => {
    setEditingAsset(asset);
    setEditTitle(asset.title || '');
    setEditAltText(asset.altText || '');
    setEditDescription(asset.description || '');
    setEditCategory(asset.category || 'general');
    setEditTags((asset.tags || []).join(', '));
    setEditError(null);
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsset) return;
    setSavingMetadata(true);
    setEditError(null);

    try {
      const tags = editTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await updateMediaAssetMetadata(editingAsset._id, {
        title: editTitle.trim(),
        altText: editAltText.trim(),
        description: editDescription.trim(),
        category: editCategory,
        tags,
      });
      if (res.success && res.data) {
        setAssets((prev) =>
          prev.map((a) => (a._id === editingAsset._id ? res.data! : a))
        );
        setEditingAsset(null);
      } else {
        setEditError(res.error || 'Failed to save metadata.');
      }
    } catch {
      setEditError('Network error updating media asset.');
    } finally {
      setSavingMetadata(false);
    }
  };

  const openUsageModal = async (asset: MediaAssetItem) => {
    setUsageAsset(asset);
    setUsageData(null);
    setUsageError(null);
    setUsageLoading(true);
    try {
      const res = await fetchMediaAssetUsage(asset._id);
      if (res.success && res.data) {
        setUsageData(res.data);
      } else {
        setUsageError(res.error || 'Unable to inspect asset usage.');
      }
    } catch {
      setUsageError('Network error checking CMS usage references.');
    } finally {
      setUsageLoading(false);
    }
  };

  const openDeleteModal = (asset: MediaAssetItem) => {
    setDeleteTargetAsset(asset);
    setDeleteError(null);
    setDeleteConflictRefs([]);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetAsset) return;
    setDeletingAsset(true);
    setDeleteError(null);
    setDeleteConflictRefs([]);
    try {
      const res = await deleteMediaAssetWithConflictCheck(deleteTargetAsset._id);
      if (res.success) {
        setAssets((prev) => prev.filter((a) => a._id !== deleteTargetAsset._id));
        setDeleteTargetAsset(null);
      } else {
        setDeleteError(res.error || 'Unable to delete media asset.');
        if (res.references) {
          setDeleteConflictRefs(res.references);
        }
        await loadMediaLibrary();
      }
    } catch {
      setDeleteError('Network error deleting media asset.');
    } finally {
      setDeletingAsset(false);
    }
  };

  const handleRetryDelete = async (asset: MediaAssetItem) => {
    setLibraryError(null);
    const res = await retryDeleteMediaAsset(asset._id);
    if (res.success) {
      setAssets((prev) => prev.filter((a) => a._id !== asset._id));
    } else {
      setLibraryError(res.error || 'Retry deletion failed.');
      await loadMediaLibrary();
    }
  };

  const handleRecoverUpload = async (asset: MediaAssetItem) => {
    setLibraryError(null);
    const res = await recoverStaleMediaUpload(asset._id);
    if (res.success && res.data) {
      setAssets((prev) =>
        prev.map((a) => (a._id === asset._id ? res.data! : a))
      );
    } else {
      setLibraryError(res.error || 'Unable to recover interrupted upload intent.');
      await loadMediaLibrary();
    }
  };

  const handleCreateGalleryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setGalCreating(true);
    setGalCreateError(null);
    try {
      const payload = {
        title: galTitle,
        url: galUrl,
        imageUrl: galUrl,
        altText: galAltText || undefined,
        caption: galCaption || undefined,
        category: galCategory,
        status: canPublishContent ? galStatus : 'draft',
      };
      const res = await createAdminItem<GalleryItem>('gallery', payload);
      if (res.success && res.data) {
        setGalleryItems((prev) => [res.data!, ...prev]);
        setShowGalleryCreate(false);
        setGalTitle('');
        setGalUrl('');
        setGalAltText('');
        setGalCaption('');
      } else {
        setGalCreateError(res.error || 'Failed to create gallery item.');
      }
    } catch {
      setGalCreateError('Network error registering gallery entry.');
    } finally {
      setGalCreating(false);
    }
  };

  const handleDeleteGalleryItem = async (id: string) => {
    if (!confirm('Remove this item from the public Media Gallery?')) return;
    const res = await deleteAdminItem('gallery', id);
    if (res.success) {
      setGalleryItems((prev) => prev.filter((item) => item._id !== id));
    } else {
      alert(res.error || 'Failed to remove gallery item');
    }
  };

  const storageDisabled = storageStatus && !storageStatus.configured;
  const permanentDeleteEnabled = Boolean(storageStatus?.permanentDeleteEnabled);

  return (
    <div className="space-y-6">
      <CMSPageHeader
        title="Media Assets & Public Gallery"
        description="Manage reusable Cloudinary website images cleanly alongside public editorial gallery entries."
        secondaryAction={
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'library' && canUploadMedia && (
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-lg shadow transition-all"
              >
                <Upload className="w-4 h-4" />
                Upload Image
              </button>
            )}
            {activeTab === 'gallery' && canEditContent && (
              <button
                type="button"
                onClick={() => setShowGalleryCreate(true)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-lg shadow transition-all"
              >
                <Plus className="w-4 h-4" />
                Add Gallery Item
              </button>
            )}
          </div>
        }
      />

      {/* Domain Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          {canViewMedia && (
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'library'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  : 'text-slate-400 hover:text-white bg-slate-900/60 border border-slate-800'
              }`}
            >
              Reusable Media Library (Cloudinary)
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'gallery'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                : 'text-slate-400 hover:text-white bg-slate-900/60 border border-slate-800'
            }`}
          >
            Public Editorial Gallery (/media-gallery)
          </button>
        </div>
      </div>

      {/* TAB 1: CLOUDINARY MEDIA LIBRARY */}
      {activeTab === 'library' && canViewMedia && (
        <div className="space-y-5">
          {storageDisabled && (
            <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-700/50 text-amber-200 text-xs flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-300">
                  Public Media Storage Is Disabled ({storageStatus?.provider})
                </p>
                <p className="text-amber-200/80 mt-0.5">
                  {storageStatus?.reason} Existing assets remain viewable, and CMS forms continue supporting existing local or external URLs.
                </p>
              </div>
            </div>
          )}

          {canDeleteMedia && storageStatus && !permanentDeleteEnabled && (
            <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-700/80 text-slate-300 text-xs flex items-start gap-3">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-100">
                  Permanent Remote Asset Deletion Is Safely Locked (MEDIA_PERMANENT_DELETE_ENABLED=false)
                </p>
                <p className="text-slate-400 mt-0.5">
                  Uploading, browsing, usage inspection, and metadata editing remain enabled. Unlink unused assets from CMS pages; permanent Cloudinary purging requires explicit backend activation.
                </p>
              </div>
            </div>
          )}

          {/* Library Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, filename, tags, or public ID..."
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500/50"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-amber-500/50"
            >
              <option value="all">All Categories</option>
              {MEDIA_CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-amber-500/50"
            >
              <option value="all">All Formats</option>
              <option value="jpg">JPEG</option>
              <option value="png">PNG</option>
              <option value="webp">WebP</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-amber-500/50"
            >
              <option value="all">All Lifecycle States</option>
              <option value="active">Active</option>
              <option value="uploading">Uploading</option>
              <option value="upload_failed">Upload Failed</option>
              <option value="pending_deletion">Pending Deletion</option>
              <option value="deletion_failed">Deletion Failed</option>
            </select>
          </div>

          {libraryError && (
            <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{libraryError}</span>
            </div>
          )}

          {libraryLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="bg-slate-900/40 border border-slate-800 rounded-xl h-72 animate-pulse"
                />
              ))}
            </div>
          ) : assets.length === 0 ? (
            <div className="p-12 text-center bg-slate-900/40 border border-slate-800 rounded-xl border-dashed space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-800/80 flex items-center justify-center mx-auto text-slate-500">
                <ImageIcon className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-white">No Media Assets Found</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Upload verified JPEG, PNG, or WebP images here so editors can select them safely across services, insights, case studies, team, awards, and client entries.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {assets.map((asset) => {
                const badge = LIFECYCLE_BADGE[asset.lifecycleStatus];
                const previewSrc = sanitizePublicMediaSrc(asset.secureUrl);
                const canRetryDelete =
                  canDeleteMedia && asset.lifecycleStatus === 'deletion_failed';
                return (
                  <div
                    key={asset._id}
                    className="group bg-slate-900/60 border border-slate-800 rounded-xl overflow-hidden hover:border-slate-700 transition-all flex flex-col"
                  >
                    <div className="aspect-[16/10] bg-slate-950 relative overflow-hidden flex items-center justify-center border-b border-slate-800/80">
                      {previewSrc ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={previewSrc}
                          alt={asset.altText || asset.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <ImageIcon className="w-8 h-8 text-slate-700" />
                      )}

                      <span
                        className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[10px] font-mono border backdrop-blur-sm ${badge.classes}`}
                      >
                        {badge.label}
                      </span>

                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-950/85 text-slate-300 border border-slate-800">
                        {asset.format}
                      </span>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold text-white truncate" title={asset.title}>
                          {asset.title}
                        </h3>
                        <p className="text-[11px] text-slate-400 truncate">
                          {asset.altText || asset.originalFilename}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-mono text-slate-500">
                          <span>
                            {asset.width}×{asset.height}
                          </span>
                          <span>•</span>
                          <span>{formatMediaFileSize(asset.bytes)}</span>
                          <span>•</span>
                          <span>{new Date(asset.createdAt).toLocaleDateString()}</span>
                        </div>
                        {asset.failureReason && (
                          <p className="text-[10px] text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded p-1.5 line-clamp-2">
                            {asset.failureReason}
                          </p>
                        )}
                      </div>

                      <div className="pt-2.5 border-t border-slate-800/60 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono text-slate-400 capitalize truncate">
                          {asset.category}
                        </span>

                        <div className="flex items-center gap-1">
                          {previewSrc && asset.lifecycleStatus === 'active' && (
                            <button
                              type="button"
                              onClick={() => handleCopyUrl(asset._id, previewSrc)}
                              title="Copy Cloudinary URL"
                              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                            >
                              {copiedKey === asset._id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openUsageModal(asset)}
                            title="Inspect CMS Usage"
                            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-amber-300 transition-colors"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>

                          {canManageMedia &&
                            (asset.lifecycleStatus === 'active' ||
                              asset.lifecycleStatus === 'upload_failed') && (
                              <button
                                type="button"
                                onClick={() => openEditModal(asset)}
                                title="Edit Metadata"
                                className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}

                          {canManageMedia && asset.lifecycleStatus === 'uploading' && (
                            <button
                              type="button"
                              onClick={() => handleRecoverUpload(asset)}
                              title="Recover Stale Uploading Intent"
                              className="p-1.5 rounded hover:bg-amber-950/40 text-amber-400 hover:text-amber-300 transition-colors"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canRetryDelete ? (
                            <button
                              type="button"
                              disabled={!permanentDeleteEnabled}
                              onClick={() => handleRetryDelete(asset)}
                              title={
                                permanentDeleteEnabled
                                  ? 'Retry Cloudinary Cleanup'
                                  : 'Permanent deletion disabled by server safety policy'
                              }
                              className="p-1.5 rounded hover:bg-amber-950/40 text-amber-400 hover:text-amber-300 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          ) : canDeleteMedia && asset.lifecycleStatus !== 'uploading' ? (
                            <button
                              type="button"
                              disabled={!permanentDeleteEnabled}
                              onClick={() => openDeleteModal(asset)}
                              title={
                                permanentDeleteEnabled
                                  ? 'Delete Media Asset'
                                  : 'Permanent deletion disabled by server safety policy'
                              }
                              className="p-1.5 rounded hover:bg-rose-950/50 text-slate-400 hover:text-rose-400 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PUBLIC EDITORIAL GALLERY (Preserved Collection) */}
      {activeTab === 'gallery' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row gap-4 justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search public gallery items..."
                value={gallerySearch}
                onChange={(e) => setGallerySearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 placeholder-slate-600 focus:outline-none focus:border-amber-500/50"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              {['all', 'brand', 'team', 'case-studies', 'general'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setGalleryCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all border ${
                    galleryCategory === cat
                      ? 'bg-amber-500/10 text-amber-300 border-amber-500/30 font-semibold'
                      : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  {cat.replace('-', ' ')}
                </button>
              ))}
            </div>
          </div>

          {galleryError && (
            <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs">
              {galleryError}
            </div>
          )}

          {galleryLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="bg-slate-900/40 border border-slate-800 rounded-xl h-64 animate-pulse"
                />
              ))}
            </div>
          ) : galleryItems.length === 0 ? (
            <div className="p-12 text-center bg-slate-900/40 border border-slate-800 rounded-xl border-dashed space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-800/80 flex items-center justify-center mx-auto text-slate-500">
                <Eye className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-white">No Public Gallery Entries</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Add curated photography here to publish directly on the public `/media-gallery` page.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {galleryItems.map((asset) => {
                const assetUrl = sanitizePublicMediaSrc(asset.imageUrl || asset.url);
                return (
                  <div
                    key={asset._id}
                    className="group bg-slate-900/60 border border-slate-800 rounded-xl overflow-hidden hover:border-slate-700 transition-all flex flex-col"
                  >
                    <div className="aspect-[16/10] bg-slate-950 relative overflow-hidden flex items-center justify-center border-b border-slate-800/80">
                      {assetUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={assetUrl}
                          alt={asset.altText || asset.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-8 h-8 text-slate-700" />
                      )}
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-950/85 text-slate-300 border border-slate-800">
                        {asset.status}
                      </span>
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <h3 className="text-xs font-semibold text-white truncate">{asset.title}</h3>
                        <p className="text-[11px] font-mono text-slate-500 truncate mt-1">
                          {assetUrl || '—'}
                        </p>
                      </div>
                      <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between">
                        <span className="text-[10px] font-mono text-slate-400 capitalize">
                          {asset.category}
                        </span>
                        {canPublishContent && (
                          <button
                            type="button"
                            onClick={() => handleDeleteGalleryItem(asset._id)}
                            className="p-1.5 rounded hover:bg-rose-950/50 text-slate-400 hover:text-rose-400"
                            title="Delete Gallery Entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Upload Modal */}
      <MediaUploadModal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        storageStatus={storageStatus}
        onUploaded={(newAsset) => {
          setAssets((prev) => [newAsset, ...prev]);
          setUploadModalOpen(false);
        }}
      />

      {/* Edit Metadata Modal */}
      {editingAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-serif font-bold text-white">Edit Media Asset Metadata</h2>
              <button
                type="button"
                onClick={() => setEditingAsset(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editError && (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-xs">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveMetadata} className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Category
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value as MediaAssetCategory)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                >
                  {MEDIA_CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Alt Text
                </label>
                <input
                  type="text"
                  value={editAltText}
                  onChange={(e) => setEditAltText(e.target.value)}
                  maxLength={300}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  maxLength={1000}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingAsset(null)}
                  className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMetadata}
                  className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                >
                  {savingMetadata ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Usage Inspection Modal */}
      {usageAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-serif font-bold text-white">CMS Usage Inspection</h2>
                <p className="text-xs text-slate-400 truncate mt-0.5">{usageAsset.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setUsageAsset(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {usageLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                Scanning all CMS collections...
              </div>
            ) : usageError ? (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-xs">
                {usageError}
              </div>
            ) : usageData ? (
              usageData.inUse ? (
                <div className="space-y-3">
                  <p className="text-xs text-amber-300 font-medium">
                    Referenced in {usageData.referenceCount} CMS record(s) (protected against accidental deletion):
                  </p>
                  <div className="max-h-60 overflow-y-auto space-y-2">
                    {usageData.references.map((ref, i) => (
                      <div
                        key={`${ref.module}-${ref.recordId}-${ref.field}-${i}`}
                        className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{ref.title}</p>
                          <p className="text-[11px] font-mono text-slate-400">
                            {ref.module} → {ref.field}
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-slate-800 text-slate-300 shrink-0">
                          {ref.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-emerald-950/30 border border-emerald-800/50 text-emerald-300 text-xs">
                  No CMS records reference this asset across published, draft, or archived content.
                </div>
              )
            ) : null}

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setUsageAsset(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {deleteTargetAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-serif font-bold text-white">Delete Media Asset</h2>
              <button
                type="button"
                onClick={() => !deletingAsset && setDeleteTargetAsset(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Permanently remove <strong className="text-white">{deleteTargetAsset.title}</strong> ({deleteTargetAsset.originalFilename}) from Cloudinary storage and the CMS registry?
            </p>

            {deleteError && (
              <div className="p-3.5 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-200 text-xs space-y-2">
                <p className="font-semibold text-rose-300">{deleteError}</p>
                {deleteConflictRefs.length > 0 && (
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
                    {deleteConflictRefs.map((ref, idx) => (
                      <div
                        key={`${ref.recordId}-${idx}`}
                        className="p-2 rounded bg-slate-950/90 border border-rose-900/50 text-[11px] flex justify-between"
                      >
                        <span className="truncate font-medium text-white">{ref.title}</span>
                        <span className="font-mono text-rose-300 shrink-0 ml-2">
                          {ref.module} ({ref.status})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteTargetAsset(null)}
                disabled={deletingAsset}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deletingAsset}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {deletingAsset ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Confirm Permanent Delete
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gallery Item Create Modal */}
      {showGalleryCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-serif font-bold text-white">Add Gallery Entry</h2>
              <button
                type="button"
                onClick={() => setShowGalleryCreate(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {galCreateError && (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800 text-rose-300 text-xs">
                {galCreateError}
              </div>
            )}

            <form onSubmit={handleCreateGalleryItem} className="space-y-4">
              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Title *
                </label>
                <input
                  type="text"
                  value={galTitle}
                  onChange={(e) => setGalTitle(e.target.value)}
                  required
                  placeholder="e.g. Executive Roundtable Brief"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <MediaSelectorField
                label="Gallery Image *"
                value={galUrl}
                onChange={setGalUrl}
                defaultCategory="general"
                placeholder="/assets/... or https://res.cloudinary.com/..."
              />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={galCategory}
                    onChange={(e) => setGalCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="brand">Brand</option>
                    <option value="team">Team</option>
                    <option value="case-studies">Case Studies</option>
                    <option value="general">General</option>
                  </select>
                </div>
                {canPublishContent && (
                  <div>
                    <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                      Status
                    </label>
                    <select
                      value={galStatus}
                      onChange={(e) => setGalStatus(e.target.value as 'draft' | 'published')}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value="published">Published</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Alt Text
                </label>
                <input
                  type="text"
                  value={galAltText}
                  onChange={(e) => setGalAltText(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                  Caption
                </label>
                <input
                  type="text"
                  value={galCaption}
                  onChange={(e) => setGalCaption(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowGalleryCreate(false)}
                  className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={galCreating || !galUrl.trim()}
                  className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                >
                  {galCreating ? 'Saving...' : 'Save Gallery Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
