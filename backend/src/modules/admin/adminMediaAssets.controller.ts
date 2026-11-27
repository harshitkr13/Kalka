import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { z } from 'zod';
import {
  MediaAsset,
  MEDIA_ASSET_CATEGORIES,
  MEDIA_ASSET_LIFECYCLE_STATUSES,
  MediaAssetCategory,
} from '../../models/MediaAsset';
import { env } from '../../config/env';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import {
  buildSafeSearchRegex,
  DEFAULT_ADMIN_LIMIT,
  DEFAULT_ADMIN_PAGE,
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  resolveAllowedSortField,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';
import {
  MAX_MEDIA_IMAGE_BYTES,
  validateUploadedPublicImage,
} from '../../utils/imageValidation';
import {
  buildServerMediaIdentity,
  getMediaStorageStatus,
  isPermanentMediaDeleteEnabled,
  resolvePublicMediaStorageProvider,
} from '../../services/storage/publicMediaStorage.service';
import { findMediaAssetReferences } from '../../services/media/mediaUsage.service';

const MAX_CONCURRENT_UPLOADS = 2; // Bounded conservatively for Render Free 512 MB RAM ceiling
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_MEDIA_IMAGE_BYTES + 512 * 1024;
const STALE_MEDIA_OPERATION_MS = 2 * 60 * 1000; // > 25s upload & 15s delete timeouts
let inFlightUploadCount = 0;
const inFlightChecksums = new Set<string>();

const mediaUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MEDIA_IMAGE_BYTES,
    files: 1,
    fields: 15,
    fieldSize: 32 * 1024,
    fieldNameSize: 100,
    parts: 20,
  },
}).single('file');

export function parseMediaUploadMultipart(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const storageStatus = getMediaStorageStatus();
  if (!storageStatus.configured) {
    return next(
      new AppError(
        storageStatus.reason || 'Public media storage is not configured.',
        503,
        storageStatus.provider === 'disabled'
          ? 'MEDIA_STORAGE_DISABLED'
          : 'MEDIA_STORAGE_MISCONFIGURED'
      )
    );
  }

  const contentType = (req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('multipart/form-data')) {
    return next(
      new AppError(
        'Invalid content type. Media upload requires multipart/form-data.',
        400,
        'INVALID_MULTIPART_REQUEST'
      )
    );
  }

  const rawContentLength = Number(req.headers['content-length']);
  if (Number.isFinite(rawContentLength) && rawContentLength > MAX_MULTIPART_ENVELOPE_BYTES) {
    return next(
      new AppError(
        'Uploaded multipart payload exceeds the maximum allowed size of 5 MiB.',
        413,
        'IMAGE_TOO_LARGE'
      )
    );
  }

  if (inFlightUploadCount >= MAX_CONCURRENT_UPLOADS) {
    return next(
      new AppError(
        'Too many concurrent media uploads are currently in progress. Please retry momentarily.',
        429,
        'MEDIA_UPLOAD_BUSY'
      )
    );
  }

  if (env.NODE_ENV !== 'test' && typeof req.setTimeout === 'function') {
    req.setTimeout(35000);
  }

  inFlightUploadCount += 1;
  let slotReleased = false;
  const releaseSlot = () => {
    if (!slotReleased) {
      slotReleased = true;
      inFlightUploadCount = Math.max(0, inFlightUploadCount - 1);
    }
  };
  res.once('finish', releaseSlot);
  res.once('close', releaseSlot);

  mediaUploadMiddleware(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }

    releaseSlot();

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            'Uploaded image exceeds the maximum allowed size of 5 MiB.',
            413,
            'IMAGE_TOO_LARGE'
          )
        );
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new AppError(
            'Exactly one image file must be uploaded under the "file" field.',
            400,
            'INVALID_MULTIPART_REQUEST'
          )
        );
      }
      return next(
        new AppError(
          'Malformed multipart media upload payload.',
          400,
          'INVALID_MULTIPART_REQUEST'
        )
      );
    }

    return next(
      new AppError(
        'Unable to process multipart media upload.',
        400,
        'INVALID_MULTIPART_REQUEST'
      )
    );
  });
}

const ALLOWED_MEDIA_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'title',
  'bytes',
  'category',
  'lifecycleStatus',
] as const;

const listMediaAssetsQuerySchema = z.object({
  page: strictPositiveIntQuery({
    field: 'page',
    defaultValue: DEFAULT_ADMIN_PAGE,
    max: MAX_PAGE_NUMBER,
  }).transform((val) => val ?? DEFAULT_ADMIN_PAGE),
  limit: strictPositiveIntQuery({
    field: 'limit',
    defaultValue: DEFAULT_ADMIN_LIMIT,
    max: MAX_PAGE_LIMIT,
  }).transform((val) => val ?? DEFAULT_ADMIN_LIMIT),
  search: strictQueryString('search', MAX_SEARCH_LENGTH),
  category: z.enum(['all', ...MEDIA_ASSET_CATEGORIES] as [string, ...string[]]).optional().default('all'),
  lifecycleStatus: z
    .enum(['all', ...MEDIA_ASSET_LIFECYCLE_STATUSES] as [string, ...string[]])
    .optional()
    .default('all'),
  format: z.enum(['all', 'jpg', 'jpeg', 'png', 'webp']).optional().default('all'),
  selectableOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
  sort: strictQueryString('sort', 50),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});

const uploadMediaMetadataSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(160).optional(),
  altText: z.string().trim().max(300).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z
    .enum(MEDIA_ASSET_CATEGORIES as [MediaAssetCategory, ...MediaAssetCategory[]])
    .optional()
    .default('general'),
  tags: z
    .union([z.array(z.string().trim().min(1).max(60)), z.string()])
    .optional()
    .transform((val) => {
      if (!val) return [];
      const arr = Array.isArray(val) ? val : val.split(',');
      return Array.from(new Set(arr.map((t) => t.trim()).filter(Boolean))).slice(0, 20);
    }),
});

const updateMediaMetadataSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(160).optional(),
  altText: z.string().trim().max(300).optional(),
  description: z.string().trim().max(1000).optional(),
  category: z.enum(MEDIA_ASSET_CATEGORIES as [MediaAssetCategory, ...MediaAssetCategory[]]).optional(),
  tags: z
    .array(z.string().trim().min(1).max(60))
    .max(20)
    .optional()
    .transform((arr) => (arr ? Array.from(new Set(arr.map((t) => t.trim()).filter(Boolean))) : undefined)),
});

const deleteMediaAssetBodySchema = z.object({
  confirmDelete: z.literal(true, {
    errorMap: () => ({
      message: 'Explicit confirmation (confirmDelete: true) is required to delete a media asset.',
    }),
  }),
});

export async function listMediaAssets(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = listMediaAssetsQuerySchema.parse(req.query);
    const filter: Record<string, unknown> = {};

    if (query.selectableOnly) {
      filter.lifecycleStatus = 'active';
    } else if (query.lifecycleStatus && query.lifecycleStatus !== 'all') {
      filter.lifecycleStatus = query.lifecycleStatus;
    }

    if (query.category && query.category !== 'all') {
      filter.category = query.category;
    }

    if (query.format && query.format !== 'all') {
      filter.format = query.format === 'jpeg' ? { $in: ['jpg', 'jpeg'] } : query.format;
    }

    const searchRegex = buildSafeSearchRegex(query.search, 'search');
    if (searchRegex) {
      filter.$or = [
        { title: searchRegex },
        { originalFilename: searchRegex },
        { altText: searchRegex },
        { description: searchRegex },
        { tags: searchRegex },
        { publicId: searchRegex },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const sortField = resolveAllowedSortField(query.sort, ALLOWED_MEDIA_SORT_FIELDS, 'createdAt');
    const sortOrder = query.order === 'asc' ? 1 : -1;

    const [assets, total] = await Promise.all([
      MediaAsset.find(filter)
        .sort({ [sortField]: sortOrder })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      MediaAsset.countDocuments(filter),
    ]);

    const storageStatus = getMediaStorageStatus();

    res.status(200).json({
      success: true,
      message: 'Media assets retrieved successfully',
      data: assets,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
        storage: storageStatus,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getMediaAssetById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid media asset ID format.', 400, 'INVALID_IDENTIFIER');
    }

    const asset = await MediaAsset.findById(id).lean();
    if (!asset) {
      throw AppError.notFound(`Media asset not found with ID '${id}'`);
    }

    const references = await findMediaAssetReferences(asset);

    sendSuccess(
      res,
      {
        ...asset,
        usage: {
          inUse: references.length > 0,
          referenceCount: references.length,
          references,
        },
      },
      'Media asset retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function getMediaAssetUsage(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid media asset ID format.', 400, 'INVALID_IDENTIFIER');
    }

    const asset = await MediaAsset.findById(id).lean();
    if (!asset) {
      throw AppError.notFound(`Media asset not found with ID '${id}'`);
    }

    const references = await findMediaAssetReferences(asset);

    sendSuccess(
      res,
      {
        assetId: String(asset._id),
        publicId: asset.publicId,
        lifecycleStatus: asset.lifecycleStatus,
        inUse: references.length > 0,
        referenceCount: references.length,
        references,
      },
      'Media asset references inspected successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function uploadMediaAsset(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  let intentDocId: string | null = null;
  let heldChecksumLock: string | null = null;

  try {
    const storageProvider = resolvePublicMediaStorageProvider();
    const file = req.file;
    const validatedImage = validateUploadedPublicImage({
      originalname: file?.originalname,
      mimetype: file?.mimetype,
      buffer: file?.buffer,
      size: file?.size,
    });

    const metadata = uploadMediaMetadataSchema.parse(req.body ?? {});

    // Zero-cost deduplication + concurrent identical-upload serialization
    const allowDuplicate = String(req.body?.allowDuplicate || '').toLowerCase() === 'true';
    const checksumKey = `${storageProvider.providerName}:${validatedImage.checksumSha256}`;
    if (!allowDuplicate) {
      if (inFlightChecksums.has(checksumKey)) {
        throw new AppError(
          'An identical image upload is already in progress. Please wait a moment and refresh the Media Library.',
          409,
          'DUPLICATE_UPLOAD_IN_PROGRESS'
        );
      }

      if (typeof MediaAsset.findOne === 'function') {
        const existingMatch = await MediaAsset.findOne({
          checksumSha256: validatedImage.checksumSha256,
          lifecycleStatus: { $in: ['active', 'uploading'] },
          storageProvider: storageProvider.providerName,
        }).lean();

        if (existingMatch?.lifecycleStatus === 'active' && existingMatch.secureUrl) {
          res.status(200).json({
            success: true,
            message:
              'Identical active image already exists; reused existing media asset without consuming duplicate storage credits.',
            data: existingMatch,
            meta: { deduplicated: true },
          });
          return;
        }

        if (existingMatch?.lifecycleStatus === 'uploading') {
          const updatedTs = new Date(existingMatch.updatedAt || existingMatch.createdAt).getTime();
          if (Date.now() - updatedTs < STALE_MEDIA_OPERATION_MS) {
            throw new AppError(
              'An identical image upload is already in progress. Please wait a moment and refresh the Media Library.',
              409,
              'DUPLICATE_UPLOAD_IN_PROGRESS'
            );
          }
        }
      }

      inFlightChecksums.add(checksumKey);
      heldChecksumLock = checksumKey;
    }

    const defaultTitle = validatedImage.originalFilename
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Untitled Media Asset';
    const title = metadata.title || defaultTitle;

    const { folder, publicId } = buildServerMediaIdentity(
      metadata.category,
      validatedImage.originalFilename
    );

    // 1. Persist explicit upload intent BEFORE triggering remote Cloudinary transfer
    let intentDoc;
    try {
      intentDoc = await MediaAsset.create({
        title,
        altText: metadata.altText,
        description: metadata.description,
        tags: metadata.tags,
        category: metadata.category,
        storageProvider: storageProvider.providerName,
        publicId,
        folder,
        originalFilename: validatedImage.originalFilename,
        mimeType: validatedImage.mimeType,
        format: validatedImage.format,
        resourceType: 'image',
        deliveryType: 'upload',
        bytes: validatedImage.bytes,
        width: validatedImage.width,
        height: validatedImage.height,
        checksumSha256: validatedImage.checksumSha256,
        lifecycleStatus: 'uploading',
        uploadedBy: req.user
          ? {
              userId: mongoose.Types.ObjectId.isValid(req.user.id)
                ? new mongoose.Types.ObjectId(req.user.id)
                : undefined,
              email: req.user.email,
              name: req.user.name,
            }
          : undefined,
      });
    } catch (createErr) {
      if (
        typeof createErr === 'object' &&
        createErr !== null &&
        'code' in createErr &&
        (createErr as { code: number }).code === 11000
      ) {
        throw new AppError(
          'An identical image upload is already in progress or this asset key already exists.',
          409,
          'DUPLICATE_UPLOAD_IN_PROGRESS'
        );
      }
      throw createErr;
    }
    intentDocId = String(intentDoc._id);

    // Narrow transition-race guard: if a concurrent multi-instance upload transitioned uploading -> active
    // between our initial lookup and intent creation (vacating the uploading partial unique index),
    // retire this unused intent and reuse the active asset before invoking remote Cloudinary upload.
    if (!allowDuplicate && typeof MediaAsset.findOne === 'function') {
      const racedActiveMatch = await MediaAsset.findOne({
        _id: { $ne: intentDoc._id },
        checksumSha256: validatedImage.checksumSha256,
        lifecycleStatus: 'active',
        storageProvider: storageProvider.providerName,
      }).lean();

      if (racedActiveMatch?.secureUrl) {
        await MediaAsset.findByIdAndDelete(intentDoc._id).catch(() => undefined);
        res.status(200).json({
          success: true,
          message:
            'Identical active image already exists; reused existing media asset without consuming duplicate storage credits.',
          data: racedActiveMatch,
          meta: { deduplicated: true },
        });
        return;
      }
    }

    // 2. Upload strictly once (no automatic retry on ambiguous/timeout remote error)
    let uploadResult;
    try {
      uploadResult = await storageProvider.uploadImage({
        buffer: validatedImage.buffer,
        publicId,
        folder,
        originalFilename: validatedImage.originalFilename,
        expectedFormat: validatedImage.format,
      });
    } catch (uploadError) {
      const reason =
        uploadError instanceof Error ? uploadError.message : 'Remote upload failed.';
      await MediaAsset.findByIdAndUpdate(intentDoc._id, {
        $set: {
          lifecycleStatus: 'upload_failed',
          failureReason: reason.slice(0, 500),
        },
      }).catch((err) => {
        logger.error('[MediaAssets] Failed to mark upload_failed intent state', {
          intentDocId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
      throw uploadError;
    }

    // 3. Finalize durable active asset record after remote confirmation
    try {
      const finalized = await MediaAsset.findByIdAndUpdate(
        intentDoc._id,
        {
          $set: {
            cloudinaryAssetId: uploadResult.cloudinaryAssetId,
            publicId: uploadResult.publicId,
            version: uploadResult.version,
            folder: uploadResult.folder,
            format: uploadResult.format,
            resourceType: uploadResult.resourceType,
            bytes: uploadResult.bytes,
            width: uploadResult.width,
            height: uploadResult.height,
            secureUrl: uploadResult.secureUrl,
            lifecycleStatus: 'active',
          },
          $unset: { failureReason: 1 },
        },
        { new: true }
      ).lean();

      sendSuccess(res, finalized, 'Media asset uploaded and registered successfully', 201);
    } catch (dbFinalizeError) {
      logger.error('[MediaAssets] Uploaded remotely but DB finalization failed — possible remote orphan requires inspection', {
        intentDocId,
        publicId: uploadResult.publicId,
        cloudinaryAssetId: uploadResult.cloudinaryAssetId,
        error: dbFinalizeError instanceof Error ? dbFinalizeError.message : String(dbFinalizeError),
      });
      throw new AppError(
        'Media uploaded to storage, but database record finalization failed. Contact an administrator before retrying.',
        500,
        'MEDIA_FINALIZATION_FAILED'
      );
    }
  } catch (error) {
    next(error);
  } finally {
    if (heldChecksumLock) {
      inFlightChecksums.delete(heldChecksumLock);
    }
  }
}

export async function updateMediaAsset(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid media asset ID format.', 400, 'INVALID_IDENTIFIER');
    }

    const existing = await MediaAsset.findById(id);
    if (!existing) {
      throw AppError.notFound(`Media asset not found with ID '${id}'`);
    }

    if (
      existing.lifecycleStatus === 'pending_deletion' ||
      existing.lifecycleStatus === 'deletion_failed'
    ) {
      throw new AppError(
        'Cannot update metadata for an asset pending deletion or flagged for cleanup.',
        409,
        'ASSET_NOT_ACTIVE'
      );
    }

    const updates = updateMediaMetadataSchema.parse(req.body);
    if (updates.title !== undefined) existing.title = updates.title;
    if (updates.altText !== undefined) existing.altText = updates.altText;
    if (updates.description !== undefined) existing.description = updates.description;
    if (updates.category !== undefined) existing.category = updates.category;
    if (updates.tags !== undefined) existing.tags = updates.tags;

    const saved = await existing.save();
    sendSuccess(res, saved.toJSON(), 'Media asset metadata updated successfully');
  } catch (error) {
    next(error);
  }
}

export async function recoverStaleUploadAsset(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid media asset ID format.', 400, 'INVALID_IDENTIFIER');
    }

    const asset = await MediaAsset.findById(id);
    if (!asset) {
      throw AppError.notFound(`Media asset not found with ID '${id}'`);
    }

    if (asset.lifecycleStatus === 'active') {
      throw new AppError(
        'Active media assets cannot be downgraded through upload recovery.',
        409,
        'ASSET_ALREADY_ACTIVE'
      );
    }

    if (
      asset.lifecycleStatus === 'pending_deletion' ||
      asset.lifecycleStatus === 'deletion_failed'
    ) {
      throw new AppError(
        'Asset is in the deletion lifecycle; use authorized deletion recovery instead.',
        409,
        'ASSET_IN_DELETION_LIFECYCLE'
      );
    }

    if (asset.lifecycleStatus === 'upload_failed') {
      sendSuccess(
        res,
        asset.toJSON ? asset.toJSON() : asset,
        'Upload intent is already in upload_failed state.'
      );
      return;
    }

    const lastUpdated = new Date(asset.updatedAt || asset.createdAt || Date.now()).getTime();
    if (Date.now() - lastUpdated < STALE_MEDIA_OPERATION_MS) {
      throw new AppError(
        'Upload operation is still within its active timeout window and cannot be recovered yet.',
        409,
        'UPLOAD_STILL_IN_PROGRESS'
      );
    }

    const staleCutoff = new Date(Date.now() - STALE_MEDIA_OPERATION_MS);
    const updated = await MediaAsset.findOneAndUpdate(
      {
        _id: id,
        lifecycleStatus: 'uploading',
        updatedAt: { $lte: staleCutoff },
      },
      {
        $set: {
          lifecycleStatus: 'upload_failed',
          failureReason:
            'Upload interrupted or abandoned before completion; safely marked upload_failed without deleting potential remote objects.',
        },
      },
      { new: true }
    );

    if (!updated) {
      throw new AppError(
        'Asset upload state changed concurrently. Refresh and inspect status.',
        409,
        'UPLOAD_RECOVERY_CONFLICT'
      );
    }

    logger.info('[MediaAssets] Recovered stale uploading intent cleanly', {
      assetId: id,
      publicId: updated.publicId,
    });

    sendSuccess(
      res,
      updated.toJSON ? updated.toJSON() : updated,
      'Interrupted upload intent recovered safely to upload_failed state.'
    );
  } catch (error) {
    next(error);
  }
}

async function performControlledAssetDeletion(
  req: Request,
  res: Response,
  next: NextFunction,
  isRetryRecovery: boolean
): Promise<void> {
  try {
    // Enforce strict server-side safety gate before allowing any permanent remote deletion
    if (!isPermanentMediaDeleteEnabled()) {
      throw new AppError(
        'Permanent remote media deletion is disabled by server safety policy (MEDIA_PERMANENT_DELETE_ENABLED=false). Unlink the asset from CMS entries to retire it safely.',
        503,
        'MEDIA_PERMANENT_DELETE_DISABLED'
      );
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid media asset ID format.', 400, 'INVALID_IDENTIFIER');
    }

    if (!isRetryRecovery) {
      deleteMediaAssetBodySchema.parse(req.body);
    }

    const asset = await MediaAsset.findById(id);
    if (!asset) {
      throw AppError.notFound(`Media asset not found with ID '${id}'`);
    }

    const staleCutoff = new Date(Date.now() - STALE_MEDIA_OPERATION_MS);
    const updatedTs = new Date(asset.updatedAt || asset.createdAt || Date.now()).getTime();
    const deletionTs = new Date(
      asset.lastDeletionAttemptAt || asset.updatedAt || asset.createdAt || Date.now()
    ).getTime();

    if (asset.lifecycleStatus === 'uploading' && Date.now() - updatedTs < STALE_MEDIA_OPERATION_MS) {
      throw new AppError(
        'Upload is currently in progress. Wait for completion or stale recovery before removing.',
        409,
        'UPLOAD_IN_PROGRESS'
      );
    }

    if (
      asset.lifecycleStatus === 'pending_deletion' &&
      (!isRetryRecovery || Date.now() - deletionTs < STALE_MEDIA_OPERATION_MS)
    ) {
      throw new AppError(
        'Asset deletion is already in progress. Wait briefly or use retry recovery if stalled.',
        409,
        'ASSET_DELETE_CONFLICT'
      );
    }

    // 1. Pre-check existing references across ALL CMS collections (published, draft, archived)
    const preCheckRefs = await findMediaAssetReferences(asset);
    if (preCheckRefs.length > 0) {
      res.status(409).json({
        success: false,
        error: {
          code: 'ASSET_IN_USE',
          message: `Cannot delete asset because it is referenced by ${preCheckRefs.length} CMS record(s). Remove references first.`,
          references: preCheckRefs,
        },
      });
      return;
    }

    const previousStatus = asset.lifecycleStatus;
    const now = new Date();

    // 2. Atomically claim pending_deletion ONLY when no active CMS reference write lease is held
    let claimedAsset: typeof asset | null = asset;
    if (typeof MediaAsset.findOneAndUpdate === 'function') {
      const allowedStatusFilter: Array<Record<string, unknown>> = [
        { lifecycleStatus: { $in: ['active', 'upload_failed', 'deletion_failed'] } },
        { lifecycleStatus: 'uploading', updatedAt: { $lte: staleCutoff } },
      ];
      if (isRetryRecovery) {
        allowedStatusFilter.push({
          lifecycleStatus: 'pending_deletion',
          lastDeletionAttemptAt: { $lte: staleCutoff },
        });
      }

      const atomicClaim = await MediaAsset.findOneAndUpdate(
        {
          _id: id,
          $and: [
            { $or: allowedStatusFilter },
            {
              $or: [
                { activeReferenceWrites: { $exists: false } },
                { activeReferenceWrites: { $lte: 0 } },
                { referenceWriteLeaseExpiresAt: { $lte: now } },
              ],
            },
          ],
        },
        {
          $set: {
            lifecycleStatus: 'pending_deletion',
            lastDeletionAttemptAt: now,
          },
          $inc: { deletionAttempts: 1 },
        },
        { new: true }
      );
      if (!atomicClaim) {
        throw new AppError(
          'Asset is already being deleted or is locked by an active CMS save. Refresh and retry.',
          409,
          'ASSET_DELETE_CONFLICT'
        );
      }
      claimedAsset = atomicClaim;
    } else {
      asset.lifecycleStatus = 'pending_deletion';
      asset.deletionAttempts = (asset.deletionAttempts || 0) + 1;
      asset.lastDeletionAttemptAt = now;
      await asset.save();
    }

    // 3. Re-check CMS usage AFTER entering pending_deletion to detect any concurrent attach race
    const postClaimRefs = await findMediaAssetReferences(claimedAsset);
    if (postClaimRefs.length > 0) {
      const rollbackStatus = previousStatus === 'active' ? 'active' : 'deletion_failed';
      const rollbackReason =
        rollbackStatus === 'deletion_failed'
          ? 'Deletion aborted because a CMS reference exists.'
          : undefined;
      if (typeof MediaAsset.findByIdAndUpdate === 'function') {
        await MediaAsset.findByIdAndUpdate(id, {
          $set: {
            lifecycleStatus: rollbackStatus,
            ...(rollbackReason ? { failureReason: rollbackReason } : {}),
          },
        }).catch(() => undefined);
      } else {
        claimedAsset.lifecycleStatus = rollbackStatus;
        if (rollbackReason) claimedAsset.failureReason = rollbackReason;
        await claimedAsset.save().catch(() => undefined);
      }

      res.status(409).json({
        success: false,
        error: {
          code: 'ASSET_IN_USE',
          message: `Cannot delete asset because it is referenced by ${postClaimRefs.length} CMS record(s). Remove references first.`,
          references: postClaimRefs,
        },
      });
      return;
    }

    let storageProvider;
    try {
      storageProvider = resolvePublicMediaStorageProvider();
    } catch (providerErr) {
      const reason =
        providerErr instanceof Error ? providerErr.message : 'Media storage unavailable.';
      if (typeof MediaAsset.findByIdAndUpdate === 'function') {
        await MediaAsset.findByIdAndUpdate(id, {
          $set: { lifecycleStatus: 'deletion_failed', failureReason: reason.slice(0, 500) },
        }).catch(() => undefined);
      } else {
        claimedAsset.lifecycleStatus = 'deletion_failed';
        claimedAsset.failureReason = reason.slice(0, 500);
        await claimedAsset.save();
      }
      throw providerErr;
    }

    try {
      const remoteOutcome = await storageProvider.deleteImage(claimedAsset.publicId);
      await MediaAsset.findByIdAndDelete(id);
      sendSuccess(
        res,
        { deleted: true, id, remoteDeleted: true, remoteResult: remoteOutcome.remoteResult },
        'Media asset permanently deleted from Cloudinary and CMS registry.'
      );
    } catch (remoteErr) {
      const reason =
        remoteErr instanceof Error ? remoteErr.message : 'Remote deletion failed.';
      if (typeof MediaAsset.findByIdAndUpdate === 'function') {
        await MediaAsset.findByIdAndUpdate(id, {
          $set: { lifecycleStatus: 'deletion_failed', failureReason: reason.slice(0, 500) },
        }).catch(() => undefined);
      } else {
        claimedAsset.lifecycleStatus = 'deletion_failed';
        claimedAsset.failureReason = reason.slice(0, 500);
        await claimedAsset.save();
      }
      throw remoteErr;
    }
  } catch (error) {
    next(error);
  }
}

export async function deleteMediaAsset(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await performControlledAssetDeletion(req, res, next, false);
}

export async function retryDeleteMediaAsset(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await performControlledAssetDeletion(req, res, next, true);
}
