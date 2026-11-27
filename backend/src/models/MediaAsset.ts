import { Schema, model, Document, Types } from 'mongoose';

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

export type MediaStorageProviderKind = 'cloudinary' | 'memory-test';

export interface IMediaAssetUploadedBy {
  userId?: Types.ObjectId;
  email?: string;
  name?: string;
}

export interface IMediaAsset extends Document {
  title: string;
  altText?: string;
  description?: string;
  tags: string[];
  category: MediaAssetCategory;
  storageProvider: MediaStorageProviderKind;
  cloudinaryAssetId?: string;
  publicId: string;
  version?: number;
  folder: string;
  originalFilename: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  format: 'jpg' | 'jpeg' | 'png' | 'webp';
  resourceType: 'image';
  deliveryType: 'upload';
  bytes: number;
  width: number;
  height: number;
  checksumSha256: string;
  secureUrl?: string;
  lifecycleStatus: MediaAssetLifecycleStatus;
  failureReason?: string;
  deletionAttempts: number;
  lastDeletionAttemptAt?: Date;
  activeReferenceWrites: number;
  referenceWriteLeaseExpiresAt?: Date;
  uploadedBy?: IMediaAssetUploadedBy;
  createdAt: Date;
  updatedAt: Date;
}

export const MEDIA_ASSET_CATEGORIES: readonly MediaAssetCategory[] = [
  'brand',
  'services',
  'industries',
  'case-studies',
  'insights',
  'clients',
  'team',
  'awards',
  'media',
  'general',
] as const;

export const MEDIA_ASSET_LIFECYCLE_STATUSES: readonly MediaAssetLifecycleStatus[] = [
  'uploading',
  'active',
  'upload_failed',
  'pending_deletion',
  'deletion_failed',
] as const;

const MediaAssetSchema = new Schema<IMediaAsset>(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    altText: { type: String, trim: true, maxlength: 300 },
    description: { type: String, trim: true, maxlength: 1000 },
    tags: [{ type: String, trim: true, maxlength: 60 }],
    category: {
      type: String,
      enum: MEDIA_ASSET_CATEGORIES,
      default: 'general',
      index: true,
    },
    storageProvider: {
      type: String,
      enum: ['cloudinary', 'memory-test'],
      required: true,
    },
    cloudinaryAssetId: {
      type: String,
      trim: true,
    },
    publicId: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    version: {
      type: Number,
      min: 1,
    },
    folder: {
      type: String,
      required: true,
      trim: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    mimeType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
    },
    format: {
      type: String,
      enum: ['jpg', 'jpeg', 'png', 'webp'],
      required: true,
    },
    resourceType: {
      type: String,
      enum: ['image'],
      default: 'image',
      required: true,
    },
    deliveryType: {
      type: String,
      enum: ['upload'],
      default: 'upload',
      required: true,
    },
    bytes: {
      type: Number,
      required: true,
      min: 1,
    },
    width: {
      type: Number,
      required: true,
      min: 1,
    },
    height: {
      type: Number,
      required: true,
      min: 1,
    },
    checksumSha256: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    secureUrl: {
      type: String,
      trim: true,
    },
    lifecycleStatus: {
      type: String,
      enum: MEDIA_ASSET_LIFECYCLE_STATUSES,
      default: 'uploading',
      required: true,
      index: true,
    },
    failureReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    deletionAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastDeletionAttemptAt: {
      type: Date,
    },
    activeReferenceWrites: {
      type: Number,
      default: 0,
      min: 0,
    },
    referenceWriteLeaseExpiresAt: {
      type: Date,
    },
    uploadedBy: {
      userId: { type: Schema.Types.ObjectId, ref: 'User' },
      email: { type: String, trim: true, lowercase: true },
      name: { type: String, trim: true },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        const { __v: _v, ...clean } = ret;
        return clean;
      },
    },
  }
);

MediaAssetSchema.index(
  { cloudinaryAssetId: 1 },
  {
    unique: true,
    partialFilterExpression: { cloudinaryAssetId: { $type: 'string' } },
  }
);
MediaAssetSchema.index(
  { checksumSha256: 1, storageProvider: 1 },
  {
    unique: true,
    partialFilterExpression: { lifecycleStatus: 'uploading' },
  }
);
MediaAssetSchema.index({ lifecycleStatus: 1, createdAt: -1 });
MediaAssetSchema.index({ category: 1, lifecycleStatus: 1, createdAt: -1 });
MediaAssetSchema.index({ checksumSha256: 1, lifecycleStatus: 1 });

export const MediaAsset = model<IMediaAsset>('MediaAsset', MediaAssetSchema);
