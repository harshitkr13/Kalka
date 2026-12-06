'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Upload,
  X,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  ShieldAlert,
  CheckCircle2,
} from 'lucide-react';
import {
  MediaAssetCategory,
  MediaAssetItem,
  MediaStorageStatusSummary,
  formatMediaFileSize,
  uploadMediaAssetFile,
} from '@/lib/api/mediaAssets';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_CLIENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
]);

export const MEDIA_CATEGORY_OPTIONS: { value: MediaAssetCategory; label: string }[] = [
  { value: 'general', label: 'General Assets' },
  { value: 'brand', label: 'Brand & Visual Identity' },
  { value: 'services', label: 'Services & Practice' },
  { value: 'industries', label: 'Industries & Sectors' },
  { value: 'case-studies', label: 'Case Studies & Campaigns' },
  { value: 'insights', label: 'Insights & Perspectives' },
  { value: 'clients', label: 'Client Marks & Logos' },
  { value: 'team', label: 'Leadership & Team' },
  { value: 'awards', label: 'Awards & Honors' },
  { value: 'media', label: 'Press & Media Mentions' },
];

interface MediaUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: (asset: MediaAssetItem) => void;
  defaultCategory?: MediaAssetCategory;
  storageStatus?: MediaStorageStatusSummary | null;
}

export const MediaUploadModal: React.FC<MediaUploadModalProps> = ({
  isOpen,
  onClose,
  onUploaded,
  defaultCategory = 'general',
  storageStatus,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MediaAssetCategory>(defaultCategory);
  const [altText, setAltText] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCategory(defaultCategory);
  }, [defaultCategory]);

  // Manage local ObjectURL preview safely and prevent memory leaks
  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  const resetForm = () => {
    setSelectedFile(null);
    setTitle('');
    setAltText('');
    setDescription('');
    setTagsInput('');
    setCategory(defaultCategory);
    setError(null);
    setDragActive(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  if (!isOpen) return null;

  const isStorageDisabled = storageStatus && !storageStatus.configured;

  const handleFileSelection = (file: File | undefined | null) => {
    setError(null);
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const validExt =
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp');

    if (!ALLOWED_CLIENT_MIME_TYPES.has(file.type.toLowerCase()) || !validExt) {
      setError('Unsupported format. Please select a static JPEG (.jpg/.jpeg), PNG (.png), or WebP (.webp) image.');
      return;
    }

    if (file.size <= 0) {
      setError('Selected image file appears empty.');
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setError(`Image size (${formatMediaFileSize(file.size)}) exceeds the maximum 5 MB limit.`);
      return;
    }

    setSelectedFile(file);
    if (!title.trim()) {
      const suggested = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (suggested.length >= 2) {
        setTitle(suggested);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please choose a JPEG, PNG, or WebP image before uploading.');
      return;
    }
    if (isStorageDisabled) {
      setError(storageStatus?.reason || 'Public media storage is currently disabled.');
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await uploadMediaAssetFile({
        file: selectedFile,
        title: title.trim() || undefined,
        altText: altText.trim() || undefined,
        description: description.trim() || undefined,
        category,
        tags,
      });

      if (res.success && res.data) {
        const uploadedAsset = res.data;
        resetForm();
        onUploaded(uploadedAsset);
      } else {
        setError(res.error || 'Failed to upload media asset.');
      }
    } catch {
      setError('A network error interrupted the media upload.');
    } finally {
      setUploading(false);
    }
  };

  const handleClose = () => {
    if (uploading) return;
    resetForm();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-upload-modal-title"
    >
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 id="media-upload-modal-title" className="text-lg font-serif font-bold text-white">
              Upload Website Image
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Static JPEG, PNG, or WebP files up to 5 MB. Stored on Cloudinary CDN for public pages.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={uploading}
            className="text-slate-400 hover:text-white p-1 rounded disabled:opacity-50"
            aria-label="Close upload modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Public Exposure Advisory */}
        <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-700/40 text-amber-200 text-[11px] flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong>Public Asset Warning:</strong> Uploaded images receive public Cloudinary delivery URLs for website visitors. Never upload confidential client files, resumes, or restricted material here.
          </span>
        </div>

        {isStorageDisabled && (
          <div className="p-3.5 rounded-lg bg-rose-950/40 border border-rose-800/80 text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-300">Cloudinary Storage Disabled</p>
              <p className="mt-0.5 text-rose-200/80">
                {storageStatus?.reason || 'Configure Cloudinary in backend environment variables to enable uploads.'}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/80 text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Drag and drop zone / file trigger */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setDragActive(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (uploading) return;
              handleFileSelection(e.dataTransfer.files?.[0]);
            }}
            className={`relative rounded-xl border-2 border-dashed p-5 transition-colors text-center ${
              dragActive
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-slate-700 bg-slate-950/70 hover:border-slate-600'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(e) => handleFileSelection(e.target.files?.[0])}
              className="sr-only"
              id="media-asset-file-input"
            />

            {previewUrl && selectedFile ? (
              <div className="space-y-3">
                <div className="mx-auto w-full max-w-xs aspect-[16/9] rounded-lg overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrl}
                    alt="Selected asset preview"
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span className="font-mono">{selectedFile.name}</span>
                  <span className="text-slate-500">({formatMediaFileSize(selectedFile.size)})</span>
                </div>
                <div className="flex items-center justify-center gap-3">
                  <label
                    htmlFor="media-asset-file-input"
                    className="cursor-pointer px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
                  >
                    Choose Different File
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    disabled={uploading}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-400 hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 py-3">
                <div className="w-11 h-11 rounded-full bg-slate-800 flex items-center justify-center mx-auto text-amber-400">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-200">
                    Drag & drop a JPEG, PNG, or WebP image here
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Maximum 5 MB • Maximum 4096×4096px • Static images only (no SVG/GIF/APNG)
                  </p>
                </div>
                <label
                  htmlFor="media-asset-file-input"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer border border-slate-700"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                  Select Image File
                </label>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                Asset Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={uploading}
                placeholder="e.g. Institutional Summit Stage"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                Asset Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MediaAssetCategory)}
                disabled={uploading}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              >
                {MEDIA_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
              Accessible Alt Text
            </label>
            <input
              type="text"
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              disabled={uploading}
              maxLength={300}
              placeholder="Concise description of the image for screen readers and SEO"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                disabled={uploading}
                placeholder="hero, corporate, portrait"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono font-semibold uppercase text-slate-300 mb-1">
                Internal Caption / Notes
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={uploading}
                maxLength={1000}
                placeholder="Context or editorial usage note"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {uploading && (
            <div className="space-y-1.5 pt-1" role="status" aria-live="polite">
              <div className="flex items-center gap-2 text-xs text-amber-300 font-mono">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Validating image signature & uploading to Cloudinary...</span>
              </div>
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full w-2/3 bg-amber-500 rounded-full animate-pulse" />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={handleClose}
              disabled={uploading}
              className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !selectedFile || Boolean(isStorageDisabled)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  Upload Asset
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
