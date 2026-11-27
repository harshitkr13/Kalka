import mongoose, { Schema, model, Document } from 'mongoose';

export type CareerApplicationStatus =
  | 'RECEIVED'
  | 'UNDER_REVIEW'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'SELECTED'
  | 'REJECTED';

export const CAREER_APPLICATION_STATUSES: CareerApplicationStatus[] = [
  'RECEIVED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'SELECTED',
  'REJECTED',
];

/**
 * Validated recruitment status workflow:
 * RECEIVED -> UNDER_REVIEW -> SHORTLISTED -> INTERVIEW_SCHEDULED -> SELECTED / REJECTED
 * Rejection is permitted from all pre-decision stages.
 * Reopening a terminal stage (SELECTED / REJECTED) back to UNDER_REVIEW requires confirmReopen=true.
 */
export const ALLOWED_APPLICATION_TRANSITIONS: Record<
  CareerApplicationStatus,
  CareerApplicationStatus[]
> = {
  RECEIVED: ['UNDER_REVIEW', 'SHORTLISTED', 'REJECTED'],
  UNDER_REVIEW: ['SHORTLISTED', 'INTERVIEW_SCHEDULED', 'REJECTED'],
  SHORTLISTED: ['INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['SELECTED', 'REJECTED'],
  SELECTED: [],
  REJECTED: [],
};

export interface IApplicationNote {
  _id?: mongoose.Types.ObjectId;
  content: string;
  author: string;
  authorId?: mongoose.Types.ObjectId;
  createdAt: Date;
}

export interface IApplicationStatusHistory {
  _id?: mongoose.Types.ObjectId;
  fromStatus: CareerApplicationStatus;
  toStatus: CareerApplicationStatus;
  changedBy: string;
  changedById?: mongoose.Types.ObjectId;
  reason?: string;
  reopened?: boolean;
  changedAt: Date;
}

export interface IResumeMetadata {
  provider: 'r2' | 'memory-test';
  objectKey: string;
  originalFilename: string;
  mimeType: 'application/pdf';
  sizeBytes: number;
  sha256: string;
  uploadedAt: Date;
}

export interface ICareerApplication extends Document {
  applicationRef: string;
  careerId: mongoose.Types.ObjectId;
  jobTitleSnapshot: string;
  jobSlugSnapshot: string;

  // Applicant details
  fullName: string;
  email: string;
  phone: string;
  relevantExperience?: string;
  currentLocation?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  coverNote?: string;
  privacyAcknowledged: boolean;
  privacyAcknowledgedAt: Date;

  // Private storage metadata (never stores a public URL)
  resume: IResumeMetadata;

  // Recruitment management
  status: CareerApplicationStatus;
  notes: IApplicationNote[];
  statusHistory: IApplicationStatusHistory[];
  reviewedBy?: mongoose.Types.ObjectId;
  reviewedAt?: Date;
  archived: boolean;
  archivedAt?: Date;
  archivedBy?: mongoose.Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}

const ApplicationNoteSchema = new Schema<IApplicationNote>(
  {
    content: { type: String, required: true, trim: true },
    author: { type: String, required: true, trim: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const StatusHistorySchema = new Schema<IApplicationStatusHistory>(
  {
    fromStatus: {
      type: String,
      enum: CAREER_APPLICATION_STATUSES,
      required: true,
    },
    toStatus: {
      type: String,
      enum: CAREER_APPLICATION_STATUSES,
      required: true,
    },
    changedBy: { type: String, required: true, trim: true },
    changedById: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, trim: true },
    reopened: { type: Boolean, default: false },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const ResumeMetadataSchema = new Schema<IResumeMetadata>(
  {
    provider: {
      type: String,
      enum: ['r2', 'memory-test'],
      required: true,
    },
    objectKey: { type: String, required: true, trim: true },
    originalFilename: { type: String, required: true, trim: true },
    mimeType: {
      type: String,
      enum: ['application/pdf'],
      required: true,
    },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true, trim: true },
    uploadedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const CareerApplicationSchema = new Schema<ICareerApplication>(
  {
    applicationRef: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    careerId: {
      type: Schema.Types.ObjectId,
      ref: 'Career',
      required: true,
      index: true,
    },
    jobTitleSnapshot: { type: String, required: true, trim: true },
    jobSlugSnapshot: { type: String, required: true, lowercase: true, trim: true },

    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    phone: { type: String, required: true, trim: true },
    relevantExperience: { type: String, trim: true },
    currentLocation: { type: String, trim: true },
    linkedinUrl: { type: String, trim: true },
    portfolioUrl: { type: String, trim: true },
    coverNote: { type: String, trim: true },
    privacyAcknowledged: { type: Boolean, required: true },
    privacyAcknowledgedAt: { type: Date, required: true },

    resume: {
      type: ResumeMetadataSchema,
      required: true,
    },

    status: {
      type: String,
      enum: CAREER_APPLICATION_STATUSES,
      default: 'RECEIVED',
      index: true,
    },
    notes: {
      type: [ApplicationNoteSchema],
      default: [],
    },
    statusHistory: {
      type: [StatusHistorySchema],
      default: [],
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    archived: { type: Boolean, default: false, index: true },
    archivedAt: { type: Date },
    archivedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  {
    timestamps: true,
    collection: 'career_applications',
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        const { __v: _v, ...clean } = ret;
        return clean;
      },
    },
  }
);

// Enforces one application per normalized candidate email per career opening cleanly at DB level
CareerApplicationSchema.index({ careerId: 1, email: 1 }, { unique: true });
CareerApplicationSchema.index({ status: 1, archived: 1, createdAt: -1 });
CareerApplicationSchema.index({ careerId: 1, status: 1, createdAt: -1 });
CareerApplicationSchema.index({ createdAt: -1 });

export const CareerApplication = model<ICareerApplication>(
  'CareerApplication',
  CareerApplicationSchema
);
