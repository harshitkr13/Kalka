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

export const publicContactSubmissionSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please enter a valid email address').max(150),
  phone: z.string().trim().min(6, 'Please provide a valid contact number').max(30),
  whatsapp: z.string().trim().max(30).optional(),
  company: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(150),
  designation: z.string().trim().max(100).optional(),
  enquiryType: z
    .string()
    .optional()
    .transform((val) => {
      if (!val) return 'GENERAL';
      const upper = val.toUpperCase();
      if (['GENERAL', 'SERVICE', 'MEDIA', 'PARTNERSHIP', 'CAREERS', 'OTHER'].includes(upper)) {
        return upper as 'GENERAL' | 'SERVICE' | 'MEDIA' | 'PARTNERSHIP' | 'CAREERS' | 'OTHER';
      }
      // Map frontend tab aliases
      if (val.toLowerCase() === 'corporate') return 'GENERAL';
      if (val.toLowerCase() === 'crisis') return 'SERVICE';
      if (val.toLowerCase() === 'talent') return 'PARTNERSHIP';
      return 'GENERAL';
    }),
  service: z.string().trim().max(100).optional(),
  serviceSlug: z.string().trim().max(100).optional(),
  industry: z.string().trim().max(100).optional(),
  urgency: z
    .enum(['standard', 'priority', 'crisis'])
    .optional()
    .default('standard'),
  message: z.string().trim().min(10, 'Executive brief must be at least 10 characters').max(3000),
  source: z
    .enum(['CONTACT_FORM', 'SERVICE_ENQUIRY', 'WHATSAPP', 'EMAIL_CTA', 'OTHER'])
    .optional()
    .default('CONTACT_FORM'),
  sourcePage: z.string().trim().max(200).optional(),
  consent: z.boolean().optional().default(true),
  // Anti-spam honeypot field. Must be empty in legitimate submissions.
  hp_company_sec: z.string().optional(),
});

export const adminUpdateLeadSchema = z.object({
  status: z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedTo: z.string().nullable().optional(),
});

export const adminAddNoteSchema = z.object({
  content: z.string().trim().min(2, 'Note content must be at least 2 characters').max(2000),
});

export const adminArchiveLeadSchema = z.object({
  archived: z.boolean(),
});

export const adminLeadQuerySchema = z.object({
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
  status: z.enum(['all', 'NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST', 'CLOSED']).optional().default('all'),
  archived: z.enum(['active', 'archived', 'all']).optional().default('active'),
  enquiryType: strictQueryString('enquiryType', 50),
  priority: z.enum(['all', 'LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional().default('all'),
  serviceSlug: strictQueryString('serviceSlug', 100),
  sort: strictQueryString('sort', 50),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});
