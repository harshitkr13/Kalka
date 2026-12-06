import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { Career } from '../../models/Career';
import { CareerApplication } from '../../models/CareerApplication';
import { env } from '../../config/env';
import { emailService } from '../../services/email/email.service';
import {
  MAX_RESUME_SIZE_BYTES,
  resumeStorageService,
  validateUploadedPdf,
} from '../../services/storage/resumeStorage.service';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import { buildSafeSearchRegex } from '../../utils/querySafety';
import { publicCareerApplicationSchema } from './career.schema';

const MAX_CONCURRENT_RESUME_UPLOADS = 5;
let activeResumeUploads = 0;

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RESUME_SIZE_BYTES,
    files: 1,
    fields: 15,
    fieldSize: 32 * 1024,
    fieldNameSize: 100,
    parts: 20,
  },
}).single('resume');

export function parseResumeMultipart(req: Request, res: Response, next: NextFunction): void {
  const storageProvider = resumeStorageService.getActiveProvider();
  if (!storageProvider.isAvailable()) {
    return next(
      new AppError(
        'Career applications are temporarily unavailable while private document storage is not configured.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      )
    );
  }

  const contentType = (req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('multipart/form-data')) {
    return next(
      new AppError(
        'Invalid content type. Career applications require multipart/form-data with a PDF resume.',
        400,
        'INVALID_MULTIPART_REQUEST'
      )
    );
  }

  if (activeResumeUploads >= MAX_CONCURRENT_RESUME_UPLOADS) {
    return next(
      new AppError(
        'Recruitment intake is temporarily busy handling concurrent submissions. Please try again in a moment.',
        503,
        'SERVICE_BUSY'
      )
    );
  }

  if (env.NODE_ENV !== 'test' && typeof req.setTimeout === 'function') {
    req.setTimeout(30000);
  }

  activeResumeUploads += 1;
  let slotReleased = false;
  const releaseUploadSlot = () => {
    if (!slotReleased) {
      slotReleased = true;
      activeResumeUploads = Math.max(0, activeResumeUploads - 1);
    }
  };
  res.once('finish', releaseUploadSlot);
  res.once('close', releaseUploadSlot);

  uploadMiddleware(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }

    releaseUploadSlot();

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            'Resume PDF exceeds the maximum allowed size of 5 MB.',
            413,
            'RESUME_TOO_LARGE'
          )
        );
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new AppError(
            'Exactly one PDF resume file must be uploaded under the "resume" field.',
            400,
            'INVALID_MULTIPART_REQUEST'
          )
        );
      }
      return next(
        new AppError(
          'Malformed multipart upload payload.',
          400,
          'INVALID_MULTIPART_REQUEST'
        )
      );
    }

    return next(
      new AppError(
        'Unable to process multipart application upload.',
        400,
        'INVALID_MULTIPART_REQUEST'
      )
    );
  });
}

function generateApplicationReference(): string {
  const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `APP-${dateStamp}-${randomSuffix}`;
}

function isApplicationRefDuplicateError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const mongoErr = err as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
    message?: string;
  };
  if (mongoErr.code !== 11000) return false;
  if (mongoErr.keyPattern && 'applicationRef' in mongoErr.keyPattern) return true;
  if (mongoErr.keyValue && 'applicationRef' in mongoErr.keyValue) return true;
  return typeof mongoErr.message === 'string' && mongoErr.message.includes('applicationRef');
}

export async function getCareers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { department, limit = 50, page = 1 } = req.query as {
      department?: string;
      limit?: number;
      page?: number;
    };

    const filter: Record<string, unknown> = { status: 'published', active: true };
    const deptRegex = buildSafeSearchRegex(department, 'department');
    if (deptRegex) {
      filter.department = { $regex: deptRegex };
    }

    const skip = (page - 1) * limit;
    const [careers, total] = await Promise.all([
      Career.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Career.countDocuments(filter),
    ]);

    sendSuccess(res, careers, 'Careers retrieved successfully', 200, {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function getCareerBySlug(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { slug } = req.params;
    const career = await Career.findOne({ slug: slug.toLowerCase(), status: 'published', active: true }).lean();

    if (!career) {
      throw AppError.notFound(`Career posting not found with slug '${slug}'`);
    }

    sendSuccess(
      res,
      {
        ...career,
        applicationsAvailable: resumeStorageService.getActiveProvider().isAvailable(),
      },
      'Career posting retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function submitCareerApplication(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { slug } = req.params;
    const normalizedSlug = slug.toLowerCase().trim();

    // 1. Validate textual fields & consent first
    const data = publicCareerApplicationSchema.parse(req.body);

    // 2. Honeypot trap (no storage, no DB, no email)
    if (data.hp_website_url && data.hp_website_url.trim().length > 0) {
      logger.info('[ANTI-SPAM]: Automated career application trapped via honeypot field');
      sendSuccess(
        res,
        {
          applicationRef: 'ACK-SIMULATED',
          status: 'RECEIVED',
        },
        'Your career application has been received.'
      );
      return;
    }

    // 3. Verify job existence and open acceptance status (never leak draft/archived job details)
    const career = await Career.findOne({ slug: normalizedSlug }).lean();
    if (!career || career.status === 'draft' || career.status === 'archived') {
      throw AppError.notFound(`Career posting not found with slug '${slug}'`);
    }
    if (career.status === 'closed' || !career.active) {
      throw new AppError(
        'This position is currently closed and is no longer accepting applications.',
        409,
        'CAREER_CLOSED'
      );
    }

    const normalizedEmail = data.email.toLowerCase().trim();

    // 4. Pre-upload duplicate check
    const existingApplication = await CareerApplication.findOne({
      careerId: career._id,
      email: normalizedEmail,
    }).lean();

    if (existingApplication) {
      throw new AppError(
        'An application with this email address has already been submitted for this role.',
        409,
        'DUPLICATE_APPLICATION'
      );
    }

    // 5. Validate resume file securely & check storage provider availability
    const validatedPdf = validateUploadedPdf({
      originalname: req.file?.originalname,
      mimetype: req.file?.mimetype,
      buffer: req.file?.buffer,
      size: req.file?.size,
    });

    const storageProvider = resumeStorageService.getActiveProvider();
    if (!storageProvider.isAvailable()) {
      throw new AppError(
        'Career applications are temporarily unavailable while private document storage is not configured.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    }

    // 6. Store resume privately outside MongoDB with cryptographic object key
    const storedResume = await storageProvider.putObject({
      careerId: String(career._id),
      file: validatedPdf,
    });

    let createdApplication;
    try {
      // 7. Re-check job availability immediately prior to persistence to catch mid-upload closure
      const stillOpenCareer = await Career.findOne({
        _id: career._id,
        status: 'published',
        active: true,
      }).lean();

      if (!stillOpenCareer) {
        throw new AppError(
          'This position was closed while your submission was being processed and is no longer accepting applications.',
          409,
          'CAREER_CLOSED'
        );
      }

      // 8. Persist application record in MongoDB (retry safely if rare applicationRef collision occurs)
      const now = new Date();
      const maxRefAttempts = 3;
      for (let attempt = 1; attempt <= maxRefAttempts; attempt++) {
        try {
          createdApplication = await CareerApplication.create({
            applicationRef: generateApplicationReference(),
            careerId: career._id,
            jobTitleSnapshot: career.title,
            jobSlugSnapshot: career.slug,
            fullName: data.fullName,
            email: normalizedEmail,
            phone: data.phone,
            relevantExperience: data.relevantExperience,
            currentLocation: data.currentLocation,
            linkedinUrl: data.linkedinUrl,
            portfolioUrl: data.portfolioUrl,
            coverNote: data.coverNote,
            privacyAcknowledged: true,
            privacyAcknowledgedAt: now,
            resume: storedResume,
            status: 'RECEIVED',
            notes: [],
            statusHistory: [
              {
                fromStatus: 'RECEIVED',
                toStatus: 'RECEIVED',
                changedBy: 'CANDIDATE_SUBMISSION',
                reason: 'Application received via public careers portal',
                changedAt: now,
              },
            ],
            archived: false,
          });
          break;
        } catch (createErr: unknown) {
          if (isApplicationRefDuplicateError(createErr)) {
            if (attempt < maxRefAttempts) {
              continue;
            }
            throw new AppError(
              'Unable to generate a unique application reference right now. Please try submitting again.',
              503,
              'APPLICATION_REF_COLLISION'
            );
          }
          throw createErr;
        }
      }

      if (!createdApplication) {
        throw new AppError(
          'Unable to complete application persistence. Please try again.',
          503,
          'APPLICATION_PERSISTENCE_FAILED'
        );
      }
    } catch (persistError: unknown) {
      // 9. Compensating cleanup of uploaded private resume object to avoid orphaned files
      try {
        await storageProvider.deleteObject(storedResume.objectKey);
      } catch (cleanupErr) {
        logger.error(
          `[CAREER APPLICATION]: Orphaned resume cleanup failed for objectKey=${storedResume.objectKey}`,
          cleanupErr
        );
      }

      const mongoErr = persistError as { code?: number };
      if (mongoErr && mongoErr.code === 11000) {
        throw new AppError(
          'An application with this email address has already been submitted for this role.',
          409,
          'DUPLICATE_APPLICATION'
        );
      }

      throw persistError;
    }

    logger.info(
      `[CAREER APPLICATION CREATED]: ref=${createdApplication.applicationRef}, role=${career.slug}`
    );

    // 10. Non-blocking transactional notifications (database & storage persistence remain primary)
    emailService
      .notifyNewCareerApplication({
        applicationReferenceId: createdApplication.applicationRef,
        applicationDatabaseId: String(createdApplication._id),
        roleTitle: createdApplication.jobTitleSnapshot,
        roleSlug: createdApplication.jobSlugSnapshot,
        department: career.department,
        fullName: createdApplication.fullName,
        email: createdApplication.email,
        adminPortalUrl: `${env.FRONTEND_URL}/admin/careers/applications/${createdApplication._id}`,
        submittedAt: createdApplication.createdAt,
      })
      .catch((emailErr) => {
        logger.warn(
          `[CAREER EMAIL WARNING]: Application ${createdApplication.applicationRef} persisted, but notification failed:`,
          emailErr
        );
      });

    sendSuccess(
      res,
      {
        applicationRef: createdApplication.applicationRef,
        roleTitle: createdApplication.jobTitleSnapshot,
        status: createdApplication.status,
        submittedAt: createdApplication.createdAt,
      },
      'Your career application has been securely received.',
      201
    );
  } catch (error) {
    next(error);
  }
}
