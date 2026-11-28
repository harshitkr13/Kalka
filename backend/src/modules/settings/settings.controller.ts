import { Request, Response, NextFunction } from 'express';
import { Settings } from '../../models/Settings';
import { sendSuccess } from '../../utils/apiResponse';

const PUBLIC_SETTINGS_FALLBACK = {
  siteName: 'Kalka Co. Media Consultancy',
  siteTagline: 'Strategic Communication. Lasting Impact.',
  siteDescription:
    'Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management.',
  contactEmail: 'kalkacomediaconsultancy@gmail.com',
  contactPhone: '+91 87450 01570 / +91 76830 15257',
  whatsappNumber: '+91 87450 01570',
  businessHours: '09:30 AM – 06:30 PM IST',
  primaryOffice: 'Faridabad, Haryana 121003',
  socialLinks: {},
  seoDefaults: {
    title: 'Kalka Co. Media Consultancy — Strategic Communication. Lasting Impact.',
    description:
      'Kalka Co. Media Consultancy is a strategic communications and public relations consultancy focused on helping businesses, brands, organizations and industry leaders build visibility, strengthen reputation and create meaningful engagement through strategic communication, media relations and reputation management.',
  },
  isMaintenanceMode: false,
};

function sanitizeOptionalString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed ? trimmed : undefined;
}

function projectPublicSettings(doc: Record<string, unknown>) {
  const rawSocial =
    doc.socialLinks && typeof doc.socialLinks === 'object'
      ? (doc.socialLinks as Record<string, unknown>)
      : {};
  const rawSeo =
    doc.seoDefaults && typeof doc.seoDefaults === 'object'
      ? (doc.seoDefaults as Record<string, unknown>)
      : {};

  return {
    siteName: sanitizeOptionalString(doc.siteName) ?? PUBLIC_SETTINGS_FALLBACK.siteName,
    siteTagline: sanitizeOptionalString(doc.siteTagline) ?? PUBLIC_SETTINGS_FALLBACK.siteTagline,
    siteDescription: sanitizeOptionalString(doc.siteDescription),
    contactEmail: sanitizeOptionalString(doc.contactEmail) ?? PUBLIC_SETTINGS_FALLBACK.contactEmail,
    contactPhone: sanitizeOptionalString(doc.contactPhone) ?? PUBLIC_SETTINGS_FALLBACK.contactPhone,
    whatsappNumber: sanitizeOptionalString(doc.whatsappNumber),
    businessHours: sanitizeOptionalString(doc.businessHours),
    primaryOffice: sanitizeOptionalString(doc.primaryOffice),
    socialLinks: {
      linkedin: sanitizeOptionalString(rawSocial.linkedin),
      twitter: sanitizeOptionalString(rawSocial.twitter),
      instagram: sanitizeOptionalString(rawSocial.instagram),
      youtube: sanitizeOptionalString(rawSocial.youtube),
      facebook: sanitizeOptionalString(rawSocial.facebook),
    },
    seoDefaults: {
      title: sanitizeOptionalString(rawSeo.title) ?? PUBLIC_SETTINGS_FALLBACK.seoDefaults.title,
      description:
        sanitizeOptionalString(rawSeo.description) ?? PUBLIC_SETTINGS_FALLBACK.seoDefaults.description,
      ogImage: sanitizeOptionalString(rawSeo.ogImage),
    },
    isMaintenanceMode: Boolean(doc.isMaintenanceMode),
    updatedAt: doc.updatedAt,
  };
}

export async function getPublicSettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawSettings = await Settings.findOne().sort({ updatedAt: -1, createdAt: 1 }).lean();

    const payload = rawSettings
      ? projectPublicSettings(rawSettings as unknown as Record<string, unknown>)
      : PUBLIC_SETTINGS_FALLBACK;

    sendSuccess(res, payload, 'Public settings retrieved successfully');
  } catch (error) {
    next(error);
  }
}
