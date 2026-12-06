import { ApiResponse, apiClient, getApiBaseUrl, resolveApiUrl } from '../api';

export type MediaAssetCategory =
  | 'brand'
  | 'services'
  | 'industries'
  | 'case-studies'
  | 'insights'
  | 'clients'
  | 'team'
  | 'awards'
  | 'media'
  | 'general';

export type MediaAssetLifecycleStatus =
  | 'uploading'
  | 'active'
  | 'upload_failed'
  | 'pending_deletion'
  | 'deletion_failed';

export interface MediaAssetItem {
  _id: string;
  title: string;
  altText?: string;
  description?: string;
  tags: string[];
  category: MediaAssetCategory;
  storageProvider: 'cloudinary' | 'memory-test';
  cloudinaryAssetId?: string;
  publicId: string;
  version?: number;
  folder: string;
  originalFilename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  format: 'jpg' | 'jpeg' | 'png' | 'webp';
  resourceType: 'image';
  bytes: number;
  width: number;
  height: number;
  checksumSha256: string;
  secureUrl?: string;
  lifecycleStatus: MediaAssetLifecycleStatus;
  failureReason?: string;
  deletionAttempts?: number;
  lastDeletionAttemptAt?: string;
  uploadedBy?: {
    userId?: string;
    email?: string;
    name?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface MediaAssetReferenceItem {
  module: string;
  recordId: string;
  title: string;
  field: string;
  status: string;
}

export interface MediaAssetUsageResult {
  assetId: string;
  publicId: string;
  lifecycleStatus: MediaAssetLifecycleStatus;
  inUse: boolean;
  referenceCount: number;
  references: MediaAssetReferenceItem[];
}

export interface MediaStorageStatusSummary {
  provider: 'disabled' | 'cloudinary' | 'memory-test';
  configured: boolean;
  permanentDeleteEnabled?: boolean;
  reason?: string;
}

export interface MediaAssetListResponse {
  success: boolean;
  data?: MediaAssetItem[];
  message?: string;
  error?: string;
  meta?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    storage?: MediaStorageStatusSummary;
  };
}

export interface DeleteMediaAssetConflictError {
  success: false;
  inUse?: boolean;
  references?: MediaAssetReferenceItem[];
  error: string;
}

export function formatMediaFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function fetchMediaAssets(params: {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  lifecycleStatus?: string;
  format?: string;
  selectableOnly?: boolean;
} = {}): Promise<MediaAssetListResponse> {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      query.set(key, String(val));
    }
  });
  const qs = query.toString() ? `?${query.toString()}` : '';
  return apiClient<MediaAssetItem[]>(`/admin/media-assets${qs}`) as Promise<MediaAssetListResponse>;
}

export async function fetchMediaAssetUsage(id: string): Promise<ApiResponse<MediaAssetUsageResult>> {
  return apiClient<MediaAssetUsageResult>(`/admin/media-assets/${id}/usage`);
}

export async function updateMediaAssetMetadata(
  id: string,
  payload: {
    title?: string;
    altText?: string;
    description?: string;
    category?: MediaAssetCategory;
    tags?: string[];
  }
): Promise<ApiResponse<MediaAssetItem>> {
  return apiClient<MediaAssetItem>(`/admin/media-assets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function uploadMediaAssetFile(input: {
  file: File;
  title?: string;
  altText?: string;
  description?: string;
  category?: MediaAssetCategory;
  tags?: string[];
}): Promise<ApiResponse<MediaAssetItem>> {
  const base = getApiBaseUrl();
  const formData = new FormData();
  formData.append('file', input.file);
  if (input.title?.trim()) formData.append('title', input.title.trim());
  if (input.altText?.trim()) formData.append('altText', input.altText.trim());
  if (input.description?.trim()) formData.append('description', input.description.trim());
  if (input.category) formData.append('category', input.category);
  if (input.tags && input.tags.length > 0) {
    formData.append('tags', input.tags.join(','));
  }

  try {
    const res = await fetch(resolveApiUrl(base, '/admin/media-assets/upload'), {
      method: 'POST',
      body: formData,
      credentials: 'include',
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.success) {
      const msg =
        (typeof json?.error?.message === 'string' && json.error.message) ||
        (typeof json?.error === 'string' && json.error) ||
        (typeof json?.message === 'string' && json.message) ||
        `Upload failed with status ${res.status}`;
      return { success: false, error: msg };
    }

    return {
      success: true,
      data: json.data as MediaAssetItem,
      message: json.message,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error uploading media asset',
    };
  }
}

export async function deleteMediaAssetWithConflictCheck(
  id: string
): Promise<{
  success: boolean;
  data?: { deleted: boolean; id: string; remoteDeleted?: boolean };
  error?: string;
  inUse?: boolean;
  references?: MediaAssetReferenceItem[];
}> {
  const base = getApiBaseUrl();
  try {
    const res = await fetch(resolveApiUrl(base, `/admin/media-assets/${id}`), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmDelete: true }),
      credentials: 'include',
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json || !json.success) {
      const refs = Array.isArray(json?.error?.references)
        ? (json.error.references as MediaAssetReferenceItem[])
        : undefined;
      const inUse = json?.error?.code === 'ASSET_IN_USE';
      const msg =
        (typeof json?.error?.message === 'string' && json.error.message) ||
        (typeof json?.error === 'string' && json.error) ||
        `Deletion failed with status ${res.status}`;
      return {
        success: false,
        error: msg,
        inUse,
        references: refs,
      };
    }

    return {
      success: true,
      data: json.data,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error deleting media asset',
    };
  }
}

export async function retryDeleteMediaAsset(
  id: string
): Promise<ApiResponse<{ deleted: boolean; id: string; remoteDeleted?: boolean }>> {
  return apiClient<{ deleted: boolean; id: string; remoteDeleted?: boolean }>(
    `/admin/media-assets/${id}/retry-delete`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}

export async function recoverStaleMediaUpload(
  id: string
): Promise<ApiResponse<MediaAssetItem>> {
  return apiClient<MediaAssetItem>(`/admin/media-assets/${id}/recover-upload`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
