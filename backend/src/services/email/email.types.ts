export type EmailDeliveryStatus =
  | 'DISABLED'
  | 'INVALID_CONFIG'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'NETWORK_OR_TIMEOUT'
  | 'UNKNOWN';

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string;
  idempotencyKey?: string;
}

export interface EmailSendResult {
  status: EmailDeliveryStatus;
  accepted: boolean;
  messageId?: string;
  statusCode?: number;
  retryable?: boolean;
  error?: string;
}

export interface LeadNotificationPayload {
  referenceId?: string;
  fullName: string;
  email: string;
  phone: string;
  whatsapp?: string;
  company: string;
  designation?: string;
  enquiryType: string;
  service?: string;
  industry?: string;
  urgency: string;
  message: string;
  source: string;
  sourcePage?: string;
  createdAt: Date;
}

export interface LeadNotificationReport {
  adminNotification: EmailSendResult;
  visitorAcknowledgement: EmailSendResult;
}

/**
 * Prepared notification payload for Phase 2D career applications.
 * Intentionally excludes applicant resume URLs because uploaded resumes must use
 * access-controlled private storage with authenticated admin download endpoints (Phase 2D),
 * never unauthenticated public HTTP links or exposed attachment URLs in emails.
 */
export interface CareerApplicationNotificationPayload {
  applicationReferenceId?: string;
  applicationDatabaseId?: string;
  roleTitle: string;
  roleSlug?: string;
  department?: string;
  fullName: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  coverNote?: string;
  adminPortalUrl?: string;
  submittedAt: Date;
}

export interface CareerApplicationNotificationReport {
  hrNotification: EmailSendResult;
  candidateAcknowledgement: EmailSendResult;
}

export interface EmailRuntimeConfig {
  enabled: boolean;
  apiKey: string;
  fromEmail: string;
  notificationReceiverEmail: string;
  replyToEmail: string;
  hrNotificationEmail: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  maxRetryDelayMs?: number;
}
