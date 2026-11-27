import { z } from 'zod';
import {
  DEFAULT_ADMIN_LIMIT,
  DEFAULT_ADMIN_PAGE,
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';

export const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const paginationQuerySchema = z.object({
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
  status: z.enum(['all', 'published', 'draft', 'archived']).optional().default('all'),
  sort: strictQueryString('sort', 50),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
  category: strictQueryString('category', MAX_SEARCH_LENGTH),
  industry: strictQueryString('industry', MAX_SEARCH_LENGTH),
});

export const careerPaginationQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['all', 'published', 'draft', 'closed', 'archived']).optional().default('all'),
});

export const clientPaginationQuerySchema = paginationQuerySchema.extend({
  approvalStatus: z
    .enum(['all', 'PENDING_APPROVAL', 'APPROVED', 'RESTRICTED'])
    .optional()
    .default('all'),
});

// Service Validation
export const createServiceSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  category: z.string().trim().max(80).optional(),
  tagline: z.string().trim().max(240).optional(),
  shortDescription: z.string().min(10, 'Short description must be at least 10 characters').max(300),
  description: z.string().min(20, 'Full description must be at least 20 characters'),
  heroImage: z.string().optional(),
  capabilities: z.array(z.string().trim().min(1)).optional().default([]),
  process: z
    .array(
      z.object({
        step: z.number(),
        title: z.string().min(1),
        description: z.string().min(1),
      })
    )
    .optional()
    .default([]),
  relatedIndustries: z.array(z.string().trim().min(1)).optional().default([]),
  featured: z.boolean().optional().default(false),
  displayOrder: z.number().optional().default(0),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateServiceSchema = createServiceSchema.partial();

// Industry Validation
export const createIndustrySchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  sectorTag: z.string().trim().max(80).optional(),
  heroExcerpt: z.string().trim().max(320).optional(),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  keyChallenges: z.array(z.string().trim().min(1)).optional().default([]),
  strategicApproach: z.string().trim().optional(),
  heroImage: z.string().optional(),
  relatedServices: z.array(z.string().trim().min(1)).optional().default([]),
  caseStudies: z.array(z.string().trim().min(1)).optional().default([]),
  featured: z.boolean().optional().default(false),
  displayOrder: z.number().optional().default(0),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateIndustrySchema = createIndustrySchema.partial();

// Case Study Validation
export const createCaseStudySchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(150),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  clientName: z.string().min(2, 'Client name must be at least 2 characters'),
  industry: z.string().min(2, 'Industry is required'),
  summary: z.string().min(10, 'Summary must be at least 10 characters'),
  challenge: z.string().min(10, 'Challenge must be at least 10 characters'),
  strategy: z.string().min(10, 'Strategy must be at least 10 characters'),
  execution: z.string().min(10, 'Execution must be at least 10 characters'),
  results: z.string().min(10, 'Results must be at least 10 characters'),
  metrics: z
    .array(
      z.object({
        label: z.string().min(1),
        value: z.string().min(1),
      })
    )
    .optional()
    .default([]),
  coverImage: z.string().optional(),
  gallery: z.array(z.string()).optional().default([]),
  mediaCoverage: z.array(z.string()).optional().default([]),
  featured: z.boolean().optional().default(false),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateCaseStudySchema = createCaseStudySchema.partial();

// Blog Validation
export const createBlogSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters').max(150),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  subtitle: z.string().optional(),
  excerpt: z.string().min(10, 'Excerpt must be at least 10 characters').max(400),
  pullQuote: z.string().trim().max(500).optional(),
  content: z.string().min(20, 'Content must be at least 20 characters'),
  author: z.object({
    name: z.string().min(2, 'Author name is required'),
    role: z.string().min(2, 'Author role is required'),
    avatar: z.string().optional(),
  }),
  coverImage: z.string().optional(),
  category: z.string().min(2, 'Category is required'),
  tags: z.array(z.string().trim().min(1)).optional().default([]),
  featured: z.boolean().optional().default(false),
  publishedAt: z.string().datetime({ offset: true }).optional().or(z.string().optional()),
  seoTitle: z.string().optional(),
  seoDescription: z.string().optional(),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateBlogSchema = createBlogSchema.partial();

// Category Validation
export const createCategorySchema = z.object({
  name: z.string().min(2, 'Category name must be at least 2 characters').max(50),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  description: z.string().optional(),
});

export const updateCategorySchema = createCategorySchema.partial();

// Client Validation
export const createClientSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  industry: z.string().min(2, 'Industry is required'),
  shortDescription: z.string().optional(),
  description: z.string().optional(),
  services: z.array(z.string().trim().min(1)).optional().default([]),
  website: z.string().optional(),
  logo: z.string().optional(),
  logoAsset: z.string().optional(),
  logoAlt: z.string().optional(),
  confidentiality: z.string().optional(),
  featured: z.boolean().optional().default(false),
  displayOrder: z.number().optional().default(0),
  approvalStatus: z
    .enum(['PENDING_APPROVAL', 'APPROVED', 'RESTRICTED'])
    .optional()
    .default('PENDING_APPROVAL'),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateClientSchema = createClientSchema.partial();

export const clientApprovalSchema = z.object({
  approvalStatus: z.enum(['PENDING_APPROVAL', 'APPROVED', 'RESTRICTED']),
});

// Media Mention Validation
export const createMediaMentionSchema = z.object({
  title: z.string().min(2, 'Title must be at least 2 characters').max(200),
  publication: z.string().min(2, 'Publication name is required').max(100),
  date: z.string().min(2, 'Date is required'),
  url: z.string().optional(),
  excerpt: z.string().min(10, 'Excerpt must be at least 10 characters'),
  coverImage: z.string().optional(),
  type: z.enum(['quote', 'feature', 'interview', 'mention']).optional().default('mention'),
  featured: z.boolean().optional().default(false),
  displayOrder: z.number().optional().default(0),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateMediaMentionSchema = createMediaMentionSchema.partial();

// Award Validation
export const createAwardSchema = z.object({
  name: z.string().min(2, 'Award name must be at least 2 characters').max(200),
  organization: z.string().min(2, 'Awarding organization is required').max(150),
  year: z.number().int().min(1950).max(2100),
  category: z.string().min(2, 'Category is required'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  image: z.string().optional(),
  externalUrl: z.string().optional(),
  featured: z.boolean().optional().default(false),
  displayOrder: z.number().optional().default(0),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateAwardSchema = createAwardSchema.partial();

// Team Member Validation
export const createTeamMemberSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  designation: z.string().min(2, 'Designation is required').max(100),
  bio: z.string().min(10, 'Biography must be at least 10 characters'),
  photo: z.string().optional(),
  expertise: z.array(z.string().trim().min(1)).optional().default([]),
  linkedinUrl: z.string().optional(),
  email: z.string().optional(),
  displayOrder: z.number().optional().default(0),
  featured: z.boolean().optional().default(false),
  status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
});

export const updateTeamMemberSchema = createTeamMemberSchema.partial();

// Career Validation
export const createCareerSchema = z.object({
  title: z.string().min(2, 'Job title must be at least 2 characters').max(150),
  slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
  department: z.string().min(2, 'Department is required'),
  location: z.string().min(2, 'Location is required'),
  employmentType: z
    .enum(['Full-time', 'Part-time', 'Contract', 'Internship'])
    .optional()
    .default('Full-time'),
  experience: z.string().min(1, 'Experience level is required'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  requirements: z.array(z.string().trim().min(1)).optional().default([]),
  responsibilities: z.array(z.string().trim().min(1)).optional().default([]),
  deadline: z.string().optional(),
  applicationEmail: z.string().email().optional().default('kalkacomediaconsultancy@gmail.com'),
  applicationUrl: z.string().optional(),
  displayOrder: z.number().optional().default(0),
  featured: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
  status: z.enum(['published', 'draft', 'closed', 'archived']).optional().default('draft'),
});

export const updateCareerSchema = createCareerSchema.partial();

// Gallery / Media Asset Validation
export const createGallerySchema = z
  .object({
    title: z.string().min(2, 'Title must be at least 2 characters').max(150),
    caption: z.string().optional(),
    category: z.string().min(2, 'Category is required'),
    imageUrl: z.string().optional(),
    url: z.string().optional(),
    filename: z.string().optional(),
    altText: z.string().optional(),
    fileSize: z.number().optional(),
    mimeType: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    aspectRatio: z.enum(['landscape', 'portrait', 'square']).optional().default('landscape'),
    tags: z.array(z.string().trim().min(1)).optional().default([]),
    featured: z.boolean().optional().default(false),
    displayOrder: z.number().optional().default(0),
    status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
  })
  .transform((data) => {
    const finalUrl = (data.imageUrl || data.url || '').trim();
    return {
      ...data,
      imageUrl: finalUrl,
    };
  })
  .refine((data) => Boolean(data.imageUrl && data.imageUrl.length > 0), {
    message: 'Image URL or path is required',
    path: ['imageUrl'],
  });

export const updateGallerySchema = z
  .object({
    title: z.string().min(2, 'Title must be at least 2 characters').max(150).optional(),
    caption: z.string().optional(),
    category: z.string().min(2, 'Category is required').optional(),
    imageUrl: z.string().optional(),
    url: z.string().optional(),
    filename: z.string().optional(),
    altText: z.string().optional(),
    fileSize: z.number().optional(),
    mimeType: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    aspectRatio: z.enum(['landscape', 'portrait', 'square']).optional(),
    tags: z.array(z.string().trim().min(1)).optional(),
    featured: z.boolean().optional(),
    displayOrder: z.number().optional(),
    status: z.enum(['published', 'draft', 'archived']).optional(),
  })
  .transform((data) => {
    const finalUrl = (data.imageUrl || data.url || '').trim();
    return {
      ...data,
      ...(finalUrl ? { imageUrl: finalUrl } : {}),
    };
  });

// Career Applications & Recruitment Workflow Validation (Phase 2D)
const isoDateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(val: string | undefined): boolean {
  if (!val) return true;
  if (!isoDateOnlyRegex.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

export const adminApplicationQuerySchema = z.object({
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
  careerId: strictQueryString('careerId', 50),
  status: z
    .enum([
      'all',
      'RECEIVED',
      'UNDER_REVIEW',
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'SELECTED',
      'REJECTED',
    ])
    .optional()
    .default('all'),
  archived: z.enum(['all', 'active', 'archived']).optional().default('active'),
  fromDate: strictQueryString('fromDate', 20).refine(
    isValidIsoCalendarDate,
    { message: 'fromDate must be a valid calendar date in YYYY-MM-DD format' }
  ),
  toDate: strictQueryString('toDate', 20).refine(
    isValidIsoCalendarDate,
    { message: 'toDate must be a valid calendar date in YYYY-MM-DD format' }
  ),
  sort: strictQueryString('sort', 50),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});

export const adminUpdateApplicationStatusSchema = z.object({
  status: z.enum([
    'RECEIVED',
    'UNDER_REVIEW',
    'SHORTLISTED',
    'INTERVIEW_SCHEDULED',
    'SELECTED',
    'REJECTED',
  ]),
  expectedCurrentStatus: z
    .enum([
      'RECEIVED',
      'UNDER_REVIEW',
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'SELECTED',
      'REJECTED',
    ])
    .optional(),
  reason: z.string().trim().max(500).optional(),
  confirmReopen: z.boolean().optional().default(false),
});

export const adminAddApplicationNoteSchema = z.object({
  content: z.string().trim().min(2, 'Note content must be at least 2 characters').max(2000),
});

export const adminArchiveApplicationSchema = z.object({
  archived: z.boolean(),
});

export const adminDeleteApplicationSchema = z.object({
  confirmPermanentDelete: z.literal(true, {
    errorMap: () => ({
      message: 'Explicit confirmation (confirmPermanentDelete: true) is required to delete an application',
    }),
  }),
});

// Phase 2G — Safe URL helpers for News, Settings, Offices, and Users
function hasControlCharacters(raw: string): boolean {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

function isSafeHttpOrHttpsUrl(raw: string): boolean {
  if (hasControlCharacters(raw)) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) return false;
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeImageReference(raw: string): boolean {
  if (raw === '') return true;
  if (hasControlCharacters(raw)) return false;
  if (raw.startsWith('/')) {
    const pathPart = raw.split(/[?#]/)[0] || '';
    if (raw.startsWith('//') || raw.startsWith('/\\') || pathPart.includes('\\')) {
      return false;
    }
    return true;
  }
  return isSafeHttpOrHttpsUrl(raw);
}

const APPROVED_SOCIAL_HOSTS: Record<string, readonly string[]> = {
  linkedin: ['linkedin.com', 'www.linkedin.com', 'in.linkedin.com'],
  twitter: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'],
  instagram: ['instagram.com', 'www.instagram.com'],
  youtube: ['youtube.com', 'www.youtube.com', 'youtu.be', 'm.youtube.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com'],
};

function socialUrlSchema(platform: keyof typeof APPROVED_SOCIAL_HOSTS) {
  return z
    .string()
    .trim()
    .max(300)
    .refine((val) => {
      if (!val) return true;
      if (hasControlCharacters(val)) return false;
      try {
        const parsed = new URL(val);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
          return false;
        }
        return APPROVED_SOCIAL_HOSTS[platform].includes(parsed.hostname.toLowerCase());
      } catch {
        return false;
      }
    }, {
      message: `Invalid ${platform} URL. Use an https:// link on an official ${platform} domain or leave blank to clear.`,
    })
    .optional();
}

const APPROVED_MAP_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
  'maps.apple.com',
  'www.openstreetmap.org',
  'openstreetmap.org',
]);

const optionalMapUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((val) => {
    if (!val) return true;
    if (hasControlCharacters(val)) return false;
    try {
      const parsed = new URL(val);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        return false;
      }
      return APPROVED_MAP_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }, { message: 'Map link must use https:// on an approved map domain (Google Maps, Apple Maps, or OpenStreetMap).' })
  .optional();

// News Validation (Phase 2G)
export const createNewsSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
    slug: z.string().regex(slugRegex, 'Slug must be lowercase alphanumeric with hyphens'),
    summary: z.string().trim().min(10, 'Summary must be at least 10 characters').max(500),
    content: z.string().trim().min(10, 'Content must be at least 10 characters').max(50000),
    category: z.string().trim().min(2, 'Category must be at least 2 characters').max(80),
    source: z.string().trim().max(160).optional(),
    externalUrl: z
      .string()
      .trim()
      .max(500)
      .refine((val) => !val || isSafeHttpOrHttpsUrl(val), {
        message: 'External link must be a valid http:// or https:// URL',
      })
      .optional(),
    coverImage: z
      .string()
      .trim()
      .max(600)
      .refine((val) => isSafeImageReference(val), {
        message: 'Cover image must be a valid local /assets/... path or http(s) URL',
      })
      .optional(),
    featured: z.boolean().optional().default(false),
    status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
    publishedAt: z
      .string()
      .trim()
      .refine((val) => !val || !Number.isNaN(new Date(val).getTime()), {
        message: 'Invalid publication date/time',
      })
      .optional(),
  })
  .strict();

export const updateNewsSchema = createNewsSchema.partial().strict();

// Settings Validation (Phase 2G — strictly rejects unknown/secret keys)
const phoneDisplayRegex = /^[0-9+\-()\s/]{6,40}$/;

export const updateSettingsSchema = z
  .object({
    siteName: z.string().trim().min(2, 'Site name must be at least 2 characters').max(140).optional(),
    siteTagline: z.string().trim().min(2, 'Tagline must be at least 2 characters').max(220).optional(),
    siteDescription: z.string().trim().max(800).optional(),
    contactEmail: z.string().trim().email('Enter a valid public contact email').max(150).optional(),
    contactPhone: z
      .string()
      .trim()
      .regex(phoneDisplayRegex, 'Enter valid public telephone numbers (6–40 chars)')
      .optional(),
    whatsappNumber: z
      .string()
      .trim()
      .refine((val) => val === '' || /^[0-9+\-\s]{7,25}$/.test(val), {
        message: 'Enter a valid WhatsApp phone number or leave blank',
      })
      .optional(),
    businessHours: z.string().trim().max(120).optional(),
    primaryOffice: z.string().trim().max(240).optional(),
    socialLinks: z
      .object({
        linkedin: socialUrlSchema('linkedin'),
        twitter: socialUrlSchema('twitter'),
        instagram: socialUrlSchema('instagram'),
        youtube: socialUrlSchema('youtube'),
        facebook: socialUrlSchema('facebook'),
      })
      .strict()
      .optional(),
    seoDefaults: z
      .object({
        title: z.string().trim().min(5, 'SEO title must be at least 5 characters').max(160).optional(),
        description: z
          .string()
          .trim()
          .min(10, 'SEO description must be at least 10 characters')
          .max(500)
          .optional(),
        ogImage: z
          .string()
          .trim()
          .max(600)
          .refine((val) => isSafeImageReference(val), {
            message: 'Open Graph image must be a valid local /assets/... path or https:// URL',
          })
          .optional(),
      })
      .strict()
      .optional(),
    isMaintenanceMode: z.boolean().optional(),
    expectedUpdatedAt: z.string().datetime({ message: 'Invalid Settings conflict timestamp' }).optional(),
  })
  .strict();

// Office Validation (Phase 2G)
export const officePaginationQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['all', 'published', 'draft', 'archived']).optional().default('all'),
});

export const createOfficeSchema = z
  .object({
    name: z.string().trim().min(2, 'Office name must be at least 2 characters').max(140),
    city: z.string().trim().min(2, 'City is required').max(100),
    state: z.string().trim().max(100).optional(),
    postalCode: z.string().trim().max(24).optional(),
    country: z.string().trim().min(2, 'Country is required').max(100),
    address: z.string().trim().min(4, 'Location line / address must be at least 4 characters').max(300),
    phone: z
      .string()
      .trim()
      .refine((val) => val === '' || phoneDisplayRegex.test(val), {
        message: 'Invalid telephone format',
      })
      .optional(),
    email: z
      .string()
      .trim()
      .refine((val) => val === '' || z.string().email().safeParse(val).success, {
        message: 'Invalid office email address',
      })
      .optional(),
    businessHours: z.string().trim().max(120).optional(),
    mapUrl: optionalMapUrlSchema,
    isHeadquarters: z.boolean().optional().default(false),
    displayOrder: z.number().int().min(0).max(9999).optional().default(0),
    status: z.enum(['published', 'draft', 'archived']).optional().default('draft'),
  })
  .strict();

export const updateOfficeSchema = createOfficeSchema.partial().strict();

// Admin User Directory & Governance Validation (Phase 2G — SUPER_ADMIN only)
export const adminUserQuerySchema = z.object({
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
  role: z
    .enum(['all', 'SUPER_ADMIN', 'CONTENT_MANAGER', 'EDITOR', 'LEAD_MANAGER', 'HR_MANAGER'])
    .optional()
    .default('all'),
  active: z.enum(['all', 'true', 'false']).optional().default('all'),
});

export const adminUpdateUserSchema = z
  .object({
    role: z
      .enum(['SUPER_ADMIN', 'CONTENT_MANAGER', 'EDITOR', 'LEAD_MANAGER', 'HR_MANAGER'])
      .optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => data.role !== undefined || data.active !== undefined, {
    message: 'Specify at least one permitted field (role or active) to update.',
  });

