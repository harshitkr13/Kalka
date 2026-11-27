import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Settings } from '../../models/Settings';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import { withMediaReferenceLease } from '../../services/media/mediaUsage.service';
import { updateSettingsSchema } from './admin.validation';

async function getOrInitializeSettingsSingleton() {
  let doc = await Settings.findOne().sort({ updatedAt: -1, createdAt: 1 });
  if (!doc) {
    try {
      doc = await Settings.create({});
    } catch (err) {
      const isDuplicateKey =
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: number }).code === 11000;
      if (!isDuplicateKey) {
        throw err;
      }
      doc = await Settings.findOne().sort({ updatedAt: -1, createdAt: 1 });
    }
  }
  if (!doc) {
    throw new AppError('Website settings singleton could not be initialized.', 503, 'DATABASE_UNAVAILABLE');
  }
  return doc;
}

export async function getAdminSettings(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const doc = await getOrInitializeSettingsSingleton();
    sendSuccess(
      res,
      doc.toJSON ? doc.toJSON() : doc,
      'Website settings retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
}

export async function updateAdminSettings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = updateSettingsSchema.parse(req.body);
    const doc = await getOrInitializeSettingsSingleton();

    const setFields: Record<string, unknown> = {};
    const unsetFields: Record<string, unknown> = {};

    if (body.siteName !== undefined) setFields.siteName = body.siteName;
    if (body.siteTagline !== undefined) setFields.siteTagline = body.siteTagline;
    if (body.siteDescription !== undefined) {
      if (body.siteDescription) setFields.siteDescription = body.siteDescription;
      else unsetFields.siteDescription = 1;
    }
    if (body.contactEmail !== undefined) setFields.contactEmail = body.contactEmail;
    if (body.contactPhone !== undefined) setFields.contactPhone = body.contactPhone;
    if (body.whatsappNumber !== undefined) {
      if (body.whatsappNumber) setFields.whatsappNumber = body.whatsappNumber;
      else unsetFields.whatsappNumber = 1;
    }
    if (body.businessHours !== undefined) {
      if (body.businessHours) setFields.businessHours = body.businessHours;
      else unsetFields.businessHours = 1;
    }
    if (body.primaryOffice !== undefined) {
      if (body.primaryOffice) setFields.primaryOffice = body.primaryOffice;
      else unsetFields.primaryOffice = 1;
    }
    if (body.isMaintenanceMode !== undefined) {
      setFields.isMaintenanceMode = body.isMaintenanceMode;
    }

    if (body.socialLinks) {
      for (const platform of ['linkedin', 'twitter', 'instagram', 'youtube', 'facebook'] as const) {
        if (body.socialLinks[platform] !== undefined) {
          const val = body.socialLinks[platform];
          if (val) {
            setFields[`socialLinks.${platform}`] = val;
          } else {
            unsetFields[`socialLinks.${platform}`] = 1;
          }
        }
      }
    }

    if (body.seoDefaults) {
      if (body.seoDefaults.title !== undefined) {
        setFields['seoDefaults.title'] = body.seoDefaults.title;
      }
      if (body.seoDefaults.description !== undefined) {
        setFields['seoDefaults.description'] = body.seoDefaults.description;
      }
      if (body.seoDefaults.ogImage !== undefined) {
        if (body.seoDefaults.ogImage) {
          setFields['seoDefaults.ogImage'] = body.seoDefaults.ogImage;
        } else {
          unsetFields['seoDefaults.ogImage'] = 1;
        }
      }
    }

    if (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) {
      setFields.updatedBy = new mongoose.Types.ObjectId(req.user.id);
    }

    const filter: Record<string, unknown> = { _id: doc._id };
    if (body.expectedUpdatedAt) {
      const expectedDate = new Date(body.expectedUpdatedAt);
      if (doc.updatedAt && Math.abs(new Date(doc.updatedAt).getTime() - expectedDate.getTime()) > 0) {
        throw new AppError(
          'Website settings were modified by another administrator. Reload latest settings before saving.',
          409,
          'SETTINGS_CONFLICT'
        );
      }
      filter.updatedAt = expectedDate;
    }

    const updateOp: Record<string, unknown> = {};
    if (Object.keys(setFields).length > 0) updateOp.$set = setFields;
    if (Object.keys(unsetFields).length > 0) updateOp.$unset = unsetFields;

    const ogCandidate = body.seoDefaults?.ogImage || undefined;
    const saved = await withMediaReferenceLease([ogCandidate], () =>
      Settings.findOneAndUpdate(filter, updateOp, {
        new: true,
        runValidators: true,
      })
    );

    if (!saved) {
      throw new AppError(
        'Website settings were modified concurrently. Reload latest settings and retry.',
        409,
        'SETTINGS_CONFLICT'
      );
    }

    logger.info('[AdminSettings] Global website settings updated', {
      actorId: req.user?.id || 'unknown',
      fieldsUpdated: Object.keys(body).filter((k) => k !== 'expectedUpdatedAt'),
    });

    sendSuccess(
      res,
      saved?.toJSON ? saved.toJSON() : saved,
      'Website settings updated successfully'
    );
  } catch (error) {
    next(error);
  }
}
