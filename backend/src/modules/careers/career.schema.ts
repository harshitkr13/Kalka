import { z } from 'zod';
import {
  MAX_PAGE_LIMIT,
  MAX_PAGE_NUMBER,
  MAX_SEARCH_LENGTH,
  strictPositiveIntQuery,
  strictQueryString,
} from '../../utils/querySafety';

export const careerQuerySchema = z.object({
  department: strictQueryString('department', MAX_SEARCH_LENGTH),
  limit: strictPositiveIntQuery({ field: 'limit', max: MAX_PAGE_LIMIT }),
  page: strictPositiveIntQuery({ field: 'page', max: MAX_PAGE_NUMBER }),
});

export const careerParamsSchema = z.object({
  slug: z.string().min(1, 'Slug is required').max(200).trim(),
});

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined))
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Please provide a valid http:// or https:// URL' }
  );

export const publicCareerApplicationSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().trim().email('Please provide a valid email address').max(150),
  phone: z
    .string()
    .trim()
    .min(6, 'Please provide a valid contact phone number')
    .max(30)
    .refine(
      (val) => /^[+\d\s().-]+$/.test(val) && val.replace(/\D/g, '').length >= 6,
      { message: 'Please provide a valid contact phone number with at least 6 digits' }
    ),
  relevantExperience: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  currentLocation: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  linkedinUrl: optionalHttpUrlSchema,
  portfolioUrl: optionalHttpUrlSchema,
  coverNote: z
    .string()
    .trim()
    .max(3000)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  privacyAcknowledged: z
    .union([z.boolean(), z.string()])
    .transform((val) => val === true || val === 'true' || val === 'on' || val === '1')
    .refine((val) => val === true, {
      message: 'Please acknowledge the applicant privacy notice before submitting.',
    }),
  // Lightweight anti-spam honeypot field
  hp_website_url: z.string().optional(),
});
