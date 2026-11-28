import { Request, Response, NextFunction } from 'express';
import mongoose, { FilterQuery } from 'mongoose';
import {
  ALLOWED_APPLICATION_TRANSITIONS,
  CAREER_APPLICATION_STATUSES,
  CareerApplication,
  CareerApplicationStatus,
  ICareerApplication,
} from '../../models/CareerApplication';
import { resumeStorageService, sanitizePdfFilename } from '../../services/storage/resumeStorage.service';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import { buildSafeSearchRegex, resolveAllowedSortField } from '../../utils/querySafety';
import {
  adminAddApplicationNoteSchema,
  adminApplicationQuerySchema,
  adminArchiveApplicationSchema,
  adminDeleteApplicationSchema,
  adminUpdateApplicationStatusSchema,
} from './admin.validation';

const ALLOWED_APPLICATION_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'fullName',
  'jobTitleSnapshot',
  'status',
  'applicationRef',
] as const;

function sanitizeApplicationForDetail(appDoc: Record<string, unknown>) {
  const resume =
    appDoc.resume && typeof appDoc.resume === 'object'
      ? (appDoc.resume as Record<string, unknown>)
      : undefined;

  return {
    ...appDoc,
    resume: resume
      ? {
          provider: resume.provider,
          originalFilename: resume.originalFilename,
          mimeType: resume.mimeType,
          sizeBytes: resume.sizeBytes,
          uploadedAt: resume.uploadedAt,
          // Never expose private storage objectKey or internal checksum tokens unnecessarily
        }
      : undefined,
  };
}

export async function listCareerApplications(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const query = adminApplicationQuerySchema.parse(req.query);
    const filter: FilterQuery<ICareerApplication> = {};

    if (query.careerId && query.careerId !== 'all') {
      if (!mongoose.Types.ObjectId.isValid(query.careerId)) {
        throw new AppError('Invalid career ID filter format', 400, 'INVALID_IDENTIFIER');
      }
      filter.careerId = new mongoose.Types.ObjectId(query.careerId);
    }

    if (query.status && query.status !== 'all') {
      filter.status = query.status;
    }

    if (query.archived === 'active') {
      filter.archived = false;
    } else if (query.archived === 'archived') {
      filter.archived = true;
    }

    if (query.fromDate || query.toDate) {
      const dateRange: Record<string, Date> = {};
      if (query.fromDate) {
        dateRange.$gte = new Date(`${query.fromDate}T00:00:00.000Z`);
      }
      if (query.toDate) {
        dateRange.$lte = new Date(`${query.toDate}T23:59:59.999Z`);
      }
      filter.createdAt = dateRange;
    }

    const searchRegex = buildSafeSearchRegex(query.search, 'search');
    if (searchRegex) {
      filter.$or = [
        { fullName: searchRegex },
        { email: searchRegex },
        { applicationRef: searchRegex },
        { jobTitleSnapshot: searchRegex },
      ];
    }

    const sortField = resolveAllowedSortField(
      query.sort,
      ALLOWED_APPLICATION_SORT_FIELDS,
      'createdAt'
    );
    const sortOrder = query.order === 'asc' ? 1 : -1;
    const skip = (query.page - 1) * query.limit;

    // Strict data-minimized list projection (omits resume.objectKey, coverNote, internal notes)
    const [applications, total] = await Promise.all([
      CareerApplication.find(filter)
        .select(
          '_id applicationRef careerId jobTitleSnapshot jobSlugSnapshot fullName email status archived archivedAt createdAt updatedAt reviewedAt'
        )
        .sort({ [sortField]: sortOrder })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      CareerApplication.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / query.limit) || 1;

    sendSuccess(res, applications, 'Career applications retrieved successfully', 200, {
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
    });
  } catch (error) {
    next(error);
  }
}

export async function getCareerApplicationById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid application ID format', 400, 'INVALID_IDENTIFIER');
    }

    const application = await CareerApplication.findById(id)
      .populate('careerId', 'title slug department location employmentType status')
      .populate('reviewedBy', 'name email role')
      .populate('archivedBy', 'name email role')
      .lean();

    if (!application) {
      throw AppError.notFound(`Career application not found with ID '${id}'`);
    }

    sendSuccess(
      res,
      sanitizeApplicationForDetail(application as unknown as Record<string, unknown>),
      'Career application details retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function updateCareerApplicationStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid application ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = adminUpdateApplicationStatusSchema.parse(req.body);
    const existing = await CareerApplication.findById(id).lean();
    if (!existing) {
      throw AppError.notFound(`Career application not found with ID '${id}'`);
    }

    const currentStatus = existing.status as CareerApplicationStatus;
    if (body.expectedCurrentStatus && body.expectedCurrentStatus !== currentStatus) {
      throw new AppError(
        `Application status was concurrently modified (current: ${currentStatus}, expected: ${body.expectedCurrentStatus}). Please refresh and retry.`,
        409,
        'CONCURRENT_MODIFICATION'
      );
    }

    const nextStatus = body.status;
    if (currentStatus === nextStatus) {
      throw new AppError(
        `Application is already in status '${currentStatus}'.`,
        422,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const isTerminal = currentStatus === 'SELECTED' || currentStatus === 'REJECTED';
    const isExceptionalReopen = isTerminal && nextStatus === 'UNDER_REVIEW' && body.confirmReopen === true;
    const allowedNext = ALLOWED_APPLICATION_TRANSITIONS[currentStatus] || [];

    if (!allowedNext.includes(nextStatus) && !isExceptionalReopen) {
      throw new AppError(
        `Transition from '${currentStatus}' to '${nextStatus}' is not permitted under recruitment policy.`,
        422,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const adminName = req.user?.name || req.user?.email || 'Administrator';
    const now = new Date();

    // Atomic conditional update enforces optimistic concurrency if two admins act simultaneously
    const updated = await CareerApplication.findOneAndUpdate(
      { _id: id, status: currentStatus },
      {
        $set: {
          status: nextStatus,
          reviewedBy: req.user?._id,
          reviewedAt: now,
        },
        $push: {
          statusHistory: {
            fromStatus: currentStatus,
            toStatus: nextStatus,
            changedBy: adminName,
            changedById: req.user?._id,
            reason: body.reason,
            reopened: isExceptionalReopen,
            changedAt: now,
          },
        },
      },
      { new: true }
    )
      .populate('careerId', 'title slug department location employmentType status')
      .populate('reviewedBy', 'name email role')
      .lean();

    if (!updated) {
      throw new AppError(
        'Application status changed concurrently by another administrator. Please refresh and try again.',
        409,
        'CONCURRENT_MODIFICATION'
      );
    }

    sendSuccess(
      res,
      sanitizeApplicationForDetail(updated as unknown as Record<string, unknown>),
      'Application status updated successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function addCareerApplicationNote(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid application ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = adminAddApplicationNoteSchema.parse(req.body);
    const adminName = req.user?.name || req.user?.email || 'Administrator';

    const updated = await CareerApplication.findByIdAndUpdate(
      id,
      {
        $push: {
          notes: {
            content: body.content,
            author: adminName,
            authorId: req.user?._id,
            createdAt: new Date(),
          },
        },
      },
      { new: true }
    )
      .populate('careerId', 'title slug department location employmentType status')
      .populate('reviewedBy', 'name email role')
      .lean();

    if (!updated) {
      throw AppError.notFound(`Career application not found with ID '${id}'`);
    }

    sendSuccess(
      res,
      sanitizeApplicationForDetail(updated as unknown as Record<string, unknown>),
      'Internal HR note added successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function archiveCareerApplication(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid application ID format', 400, 'INVALID_IDENTIFIER');
    }

    const body = adminArchiveApplicationSchema.parse(req.body);
    const now = new Date();

    const updated = await CareerApplication.findByIdAndUpdate(
      id,
      body.archived
        ? {
            $set: {
              archived: true,
              archivedAt: now,
              archivedBy: req.user?._id,
            },
          }
        : {
            $set: { archived: false },
            $unset: { archivedAt: '', archivedBy: '' },
          },
      { new: true }
    )
      .populate('careerId', 'title slug department location employmentType status')
      .lean();

    if (!updated) {
      throw AppError.notFound(`Career application not found with ID '${id}'`);
    }

    sendSuccess(
      res,
      sanitizeApplicationForDetail(updated as unknown as Record<string, unknown>),
      body.archived ? 'Application archived successfully' : 'Application restored from archive'
    );
  } catch (error) {
    next(error);
  }
}

const MAX_CONCURRENT_RESUME_DOWNLOADS = 4;
let activeResumeDownloads = 0;

export async function downloadCareerApplicationResume(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  let slotAcquired = false;
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid application ID format', 400, 'INVALID_IDENTIFIER');
    }

    if (activeResumeDownloads >= MAX_CONCURRENT_RESUME_DOWNLOADS) {
      throw new AppError(
        'Too many concurrent resume downloads are in progress. Please retry in a moment.',
        429,
        'RESUME_DOWNLOAD_BUSY'
      );
    }

    activeResumeDownloads += 1;
    slotAcquired = true;

    const application = await CareerApplication.findById(id)
      .select('applicationRef resume')
      .lean();

    if (!application) {
      throw AppError.notFound(`Career application not found with ID '${id}'`);
    }

    if (!application.resume?.objectKey) {
      throw AppError.notFound('Resume metadata missing for this application');
    }

    const storageProvider = resumeStorageService.getActiveProvider();
    if (
      !storageProvider.isAvailable() ||
      (application.resume.provider && application.resume.provider !== storageProvider.name)
    ) {
      throw new AppError(
        'Private resume storage is unavailable or does not match the stored object provider.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    }

    const disconnectController = new AbortController();
    const onPrematureClose = () => {
      if (!res.writableFinished) {
        disconnectController.abort();
      }
    };
    res.once('close', onPrematureClose);

    let downloaded;
    try {
      downloaded = await storageProvider.getObject(application.resume.objectKey, {
        signal: disconnectController.signal,
      });
    } finally {
      res.removeListener('close', onPrematureClose);
    }
    const safeDownloadName = sanitizePdfFilename(
      `${application.applicationRef}-${application.resume.originalFilename || 'resume.pdf'}`
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(downloaded.sizeBytes));

    res.status(200).send(downloaded.buffer);
  } catch (error) {
    next(error);
  } finally {
    if (slotAcquired) {
      activeResumeDownloads = Math.max(0, activeResumeDownloads - 1);
    }
  }
}

export async function deleteCareerApplication(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new AppError('Invalid application ID format', 400, 'INVALID_IDENTIFIER');
    }

    adminDeleteApplicationSchema.parse(req.body);

    const existing = await CareerApplication.findByIdAndDelete(id).lean();
    if (!existing) {
      throw AppError.notFound(`Career application not found with ID '${id}'`);
    }

    let storageDeleted = true;
    if (existing.resume?.objectKey) {
      const storageProvider = resumeStorageService.getActiveProvider();
      const providerMatches =
        !existing.resume.provider || existing.resume.provider === storageProvider.name;

      if (!storageProvider.isAvailable() || !providerMatches) {
        storageDeleted = false;
        logger.error(
          `[CAREER APPLICATION]: Resume storage deletion skipped/deferred after DB purge because storage provider '${storageProvider.name}' is unavailable or mismatched (storedProvider=${existing.resume.provider || 'unknown'}, objectKey=${existing.resume.objectKey})`
        );
      } else {
        try {
          await storageProvider.deleteObject(existing.resume.objectKey);
        } catch (err) {
          storageDeleted = false;
          logger.error(
            `[CAREER APPLICATION]: Resume storage deletion failed after DB purge (objectKey=${existing.resume.objectKey})`,
            err
          );
        }
      }
    }

    sendSuccess(
      res,
      {
        deleted: true,
        id,
        applicationRef: existing.applicationRef,
        storageDeleted,
      },
      'Career application permanently deleted'
    );
  } catch (error) {
    next(error);
  }
}

export { CAREER_APPLICATION_STATUSES };
