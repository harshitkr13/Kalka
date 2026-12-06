import crypto from 'crypto';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';
import { env } from '../../config/env';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import { SupportedImageFormat } from '../../utils/imageValidation';
import { MediaAssetCategory, MediaStorageProviderKind } from '../../models/MediaAsset';

const CLOUDINARY_UPLOAD_TIMEOUT_MS = 25000;
const CLOUDINARY_DESTROY_TIMEOUT_MS = 15000;
const ALLOWED_CLOUDINARY_FORMATS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export interface UploadedPublicMediaResult {
  provider: MediaStorageProviderKind;
  cloudinaryAssetId?: string;
  publicId: string;
  version?: number;
  folder: string;
  format: 'jpg' | 'jpeg' | 'png' | 'webp';
  resourceType: 'image';
  bytes: number;
  width: number;
  height: number;
  secureUrl: string;
}

export interface MediaStorageStatusSummary {
  provider: 'disabled' | MediaStorageProviderKind;
  configured: boolean;
  permanentDeleteEnabled: boolean;
  reason?: string;
}

export interface PublicMediaStorageProvider {
  readonly providerName: MediaStorageProviderKind;
  uploadImage(input: {
    buffer: Buffer;
    publicId: string;
    folder: string;
    originalFilename: string;
    expectedFormat: SupportedImageFormat;
  }): Promise<UploadedPublicMediaResult>;
  deleteImage(publicId: string): Promise<{ deleted: boolean; remoteResult: string }>;
}

function getEffectiveProvider(): 'disabled' | 'cloudinary' | 'memory-test' {
  return (process.env.MEDIA_STORAGE_PROVIDER || env.MEDIA_STORAGE_PROVIDER || 'disabled') as
    | 'disabled'
    | 'cloudinary'
    | 'memory-test';
}

function getCloudinaryCredentials(): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} {
  return {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME ?? env.CLOUDINARY_CLOUD_NAME ?? '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY ?? env.CLOUDINARY_API_KEY ?? '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET ?? env.CLOUDINARY_API_SECRET ?? '').trim(),
  };
}

export function isPermanentMediaDeleteEnabled(): boolean {
  const raw = process.env.MEDIA_PERMANENT_DELETE_ENABLED;
  if (raw !== undefined) {
    return raw.trim().toLowerCase() === 'true';
  }
  return Boolean(env.MEDIA_PERMANENT_DELETE_ENABLED);
}

/**
 * Reports whether public media uploads and remote deletions are enabled and cleanly configured.
 * Does NOT expose secrets or crash CMS operations when disabled/misconfigured.
 */
export function getMediaStorageStatus(): MediaStorageStatusSummary {
  const permanentDeleteEnabled = isPermanentMediaDeleteEnabled();
  const provider = getEffectiveProvider();
  if (provider === 'disabled') {
    return {
      provider: 'disabled',
      configured: false,
      permanentDeleteEnabled,
      reason: 'Public media uploads are currently disabled (MEDIA_STORAGE_PROVIDER=disabled).',
    };
  }

  if (provider === 'memory-test') {
    const activeEnv = (process.env.NODE_ENV || env.NODE_ENV || '').trim();
    if (activeEnv !== 'test') {
      return {
        provider: 'memory-test',
        configured: false,
        permanentDeleteEnabled,
        reason: 'memory-test storage provider is strictly restricted to isolated NODE_ENV=test environments.',
      };
    }
    return { provider: 'memory-test', configured: true, permanentDeleteEnabled };
  }

  const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();
  if (!cloudName || !apiKey || !apiSecret) {
    return {
      provider: 'cloudinary',
      configured: false,
      permanentDeleteEnabled,
      reason:
        'Cloudinary credentials are incomplete. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in backend environment.',
    };
  }

  if (
    /[\r\n\0\s]/.test(cloudName) ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(cloudName) ||
    /[\r\n\0\s]/.test(apiKey) ||
    /[\r\n\0\s]/.test(apiSecret)
  ) {
    return {
      provider: 'cloudinary',
      configured: false,
      permanentDeleteEnabled,
      reason: 'Cloudinary credential format is invalid.',
    };
  }

  return { provider: 'cloudinary', configured: true, permanentDeleteEnabled };
}

/**
 * Generates an immutable server-controlled Cloudinary folder & publicId for an image category.
 */
export function buildServerMediaIdentity(
  category: MediaAssetCategory,
  sanitizedFilename: string
): { folder: string; publicId: string } {
  const safeCat = category.replace(/[^a-z0-9-]/g, '') || 'general';
  const folder = `kalka/media/${safeCat}`;
  const stem = sanitizedFilename
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'asset';
  const uniqueSuffix = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
  return {
    folder,
    publicId: `${folder}/${uniqueSuffix}-${stem}`,
  };
}

// Non-production isolated in-memory test store
interface MemoryStoredImage {
  buffer: Buffer;
  result: UploadedPublicMediaResult;
}
const memoryImageStore = new Map<string, MemoryStoredImage>();

export function __resetMemoryMediaStoreForTests(): void {
  memoryImageStore.clear();
}

export function __getMemoryMediaStoreCountForTests(): number {
  return memoryImageStore.size;
}

class MemoryTestMediaStorageProvider implements PublicMediaStorageProvider {
  readonly providerName = 'memory-test' as const;

  async uploadImage(input: {
    buffer: Buffer;
    publicId: string;
    folder: string;
    originalFilename: string;
    expectedFormat: SupportedImageFormat;
  }): Promise<UploadedPublicMediaResult> {
    const simulatedId = `mem_${crypto.randomBytes(8).toString('hex')}`;
    const ext = input.expectedFormat === 'jpg' ? 'jpg' : input.expectedFormat;
    const secureUrl = `https://res.cloudinary.com/kalka-test/image/upload/v1/${input.publicId}.${ext}`;
    const result: UploadedPublicMediaResult = {
      provider: 'memory-test',
      cloudinaryAssetId: simulatedId,
      publicId: input.publicId,
      version: 1,
      folder: input.folder,
      format: input.expectedFormat,
      resourceType: 'image',
      bytes: input.buffer.length,
      width: 1200,
      height: 800,
      secureUrl,
    };
    memoryImageStore.set(input.publicId, { buffer: input.buffer, result });
    return result;
  }

  async deleteImage(publicId: string): Promise<{ deleted: boolean; remoteResult: string }> {
    if (!isPermanentMediaDeleteEnabled()) {
      throw new AppError(
        'Permanent remote media deletion is disabled by server safety policy (MEDIA_PERMANENT_DELETE_ENABLED=false).',
        503,
        'MEDIA_PERMANENT_DELETE_DISABLED'
      );
    }

    const existed = memoryImageStore.delete(publicId);
    return {
      deleted: true,
      remoteResult: existed ? 'ok' : 'not found',
    };
  }
}

class CloudinaryMediaStorageProvider implements PublicMediaStorageProvider {
  readonly providerName = 'cloudinary' as const;

  private configureClient(): { cloudName: string; apiKey: string; apiSecret: string } {
    const creds = getCloudinaryCredentials();
    cloudinary.config({
      cloud_name: creds.cloudName,
      api_key: creds.apiKey,
      api_secret: creds.apiSecret,
      secure: true,
    });
    return creds;
  }

  async uploadImage(input: {
    buffer: Buffer;
    publicId: string;
    folder: string;
    originalFilename: string;
    expectedFormat: SupportedImageFormat;
  }): Promise<UploadedPublicMediaResult> {
    const creds = this.configureClient();

    // Never reuse or pass raw client params; pass only explicit server-generated identity & strict image options
    // Keep public_id without folder duplication by passing exact full public_id and overwrite: false
    const response = await new Promise<UploadApiResponse>((resolve, reject) => {
      let settled = false;
      let streamRef: ReturnType<typeof cloudinary.uploader.upload_stream> | null = null;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            streamRef?.destroy();
          } catch {
            // ignore stream destroy errors during timeout cleanup
          }
          reject(
            new AppError(
              'Media storage upload timed out before Cloudinary confirmed completion. Check upload status before retrying.',
              504,
              'MEDIA_UPLOAD_TIMEOUT'
            )
          );
        }
      }, CLOUDINARY_UPLOAD_TIMEOUT_MS);

      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'image',
          type: 'upload',
          public_id: input.publicId,
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          allowed_formats: ['jpg', 'png', 'webp'],
          timeout: CLOUDINARY_UPLOAD_TIMEOUT_MS,
        },
        (error, result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);

          if (error) {
            const msg = error.message || 'Cloudinary upload failed';
            logger.warn('[Cloudinary] Upload failed', {
              publicId: input.publicId,
              httpCode: (error as { http_code?: number }).http_code,
              message: msg,
            });
            reject(
              new AppError(
                'Remote media upload failed before storage could confirm the asset.',
                502,
                'MEDIA_UPLOAD_FAILED'
              )
            );
            return;
          }

          if (!result) {
            reject(
              new AppError(
                'Remote media provider returned an empty upload response.',
                502,
                'MEDIA_UPLOAD_FAILED'
              )
            );
            return;
          }

          resolve(result);
        }
      );
      streamRef = stream;

      stream.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        logger.warn('[Cloudinary] Upload stream error', {
          publicId: input.publicId,
          message: err instanceof Error ? err.message : 'stream error',
        });
        reject(
          new AppError(
            'Media upload stream interrupted before storage confirmation.',
            502,
            'MEDIA_UPLOAD_FAILED'
          )
        );
      });

      stream.end(input.buffer);
    });

    // Strict post-upload response verification
    const formatNormalized = String(response.format || '').toLowerCase();
    const expectedUrlPrefix = `https://res.cloudinary.com/${creds.cloudName}/image/upload/`;
    if (
      response.resource_type !== 'image' ||
      !ALLOWED_CLOUDINARY_FORMATS.has(formatNormalized) ||
      !response.secure_url ||
      !response.secure_url.startsWith(expectedUrlPrefix) ||
      response.public_id !== input.publicId ||
      typeof response.bytes !== 'number' ||
      response.bytes <= 0 ||
      typeof response.width !== 'number' ||
      response.width <= 0 ||
      typeof response.height !== 'number' ||
      response.height <= 0
    ) {
      logger.error('[Cloudinary] Upload response failed post-upload integrity verification', {
        publicId: response.public_id,
        resourceType: response.resource_type,
        format: response.format,
      });
      throw new AppError(
        'Uploaded image failed remote integrity verification.',
        502,
        'MEDIA_UPLOAD_VERIFICATION_FAILED'
      );
    }

    return {
      provider: 'cloudinary',
      cloudinaryAssetId: response.asset_id,
      publicId: response.public_id,
      version: response.version,
      folder: response.folder || input.folder,
      format: formatNormalized as 'jpg' | 'jpeg' | 'png' | 'webp',
      resourceType: 'image',
      bytes: response.bytes,
      width: response.width,
      height: response.height,
      secureUrl: response.secure_url,
    };
  }

  async deleteImage(publicId: string): Promise<{ deleted: boolean; remoteResult: string }> {
    if (!isPermanentMediaDeleteEnabled()) {
      throw new AppError(
        'Permanent remote media deletion is disabled by server safety policy (MEDIA_PERMANENT_DELETE_ENABLED=false).',
        503,
        'MEDIA_PERMANENT_DELETE_DISABLED'
      );
    }

    this.configureClient();

    const destroyResult = await Promise.race([
      cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        type: 'upload',
        invalidate: true,
      }),
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => {
          reject(
            new AppError(
              'Timed out waiting for Cloudinary asset deletion.',
              504,
              'MEDIA_DELETE_TIMEOUT'
            )
          );
        }, CLOUDINARY_DESTROY_TIMEOUT_MS);
      }),
    ]);

    const outcome = String((destroyResult as { result?: string })?.result || '').toLowerCase();
    if (outcome === 'ok' || outcome === 'not found') {
      return { deleted: true, remoteResult: outcome };
    }

    logger.warn('[Cloudinary] Unexpected destroy outcome', { publicId, outcome });
    throw new AppError(
      `Remote media deletion returned unexpected status (${outcome || 'unknown'}).`,
      502,
      'MEDIA_DELETE_FAILED'
    );
  }
}

let customTestProviderOverride: PublicMediaStorageProvider | null = null;

export function __setPublicMediaStorageProviderForTests(
  provider: PublicMediaStorageProvider | null
): void {
  customTestProviderOverride = provider;
}

export function resolvePublicMediaStorageProvider(): PublicMediaStorageProvider {
  if (customTestProviderOverride) {
    return customTestProviderOverride;
  }

  const status = getMediaStorageStatus();
  if (!status.configured) {
    throw new AppError(
      status.reason || 'Public media storage is not configured.',
      503,
      status.provider === 'disabled' ? 'MEDIA_STORAGE_DISABLED' : 'MEDIA_STORAGE_MISCONFIGURED'
    );
  }

  if (status.provider === 'memory-test') {
    return new MemoryTestMediaStorageProvider();
  }

  return new CloudinaryMediaStorageProvider();
}
