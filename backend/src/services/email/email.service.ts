import crypto from 'crypto';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import {
  CareerApplicationNotificationPayload,
  CareerApplicationNotificationReport,
  EmailRuntimeConfig,
  EmailSendResult,
  LeadNotificationPayload,
  LeadNotificationReport,
  SendEmailOptions,
} from './email.types';
import {
  buildAdminLeadNotification,
  buildCandidateApplicationAcknowledgement,
  buildCareerApplicationNotification,
  buildVisitorAcknowledgement,
  OFFICIAL_CONTACT_EMAIL,
  sanitizeSingleLine,
} from './email.templates';

const RESEND_EMAILS_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 250;
const DEFAULT_MAX_RETRY_DELAY_MS = 3000;
const MAX_IDEMPOTENCY_KEY_LENGTH = 256;

const PLAIN_EMAIL_REGEX = /^[^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+$/;
const SENDER_WITH_NAME_REGEX = /^[^<>\r\n]+<\s*([^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+)\s*>$/;

export function normalizeIdempotencyKey(rawKey: string | undefined): string | undefined {
  if (!rawKey) return undefined;
  const cleaned = sanitizeSingleLine(rawKey);
  if (!cleaned) return undefined;
  if (cleaned.length <= MAX_IDEMPOTENCY_KEY_LENGTH) {
    return cleaned;
  }
  const digest = crypto.createHash('sha256').update(cleaned).digest('hex').slice(0, 16);
  const prefixLength = MAX_IDEMPOTENCY_KEY_LENGTH - digest.length - 1;
  return `${cleaned.slice(0, prefixLength)}-${digest}`;
}

export function parseRetryAfterMs(retryAfterHeader: string | null | undefined): number | null {
  if (!retryAfterHeader) return null;
  const trimmed = retryAfterHeader.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
  }

  const parsedDateMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedDateMs)) {
    return Math.max(0, parsedDateMs - Date.now());
  }

  return null;
}

export function isValidPlainEmail(email: string): boolean {
  return Boolean(email) && !/[\r\n\0]/.test(email) && PLAIN_EMAIL_REGEX.test(email.trim());
}

export function isValidSenderHeader(sender: string): boolean {
  if (!sender || /[\r\n\0]/.test(sender)) {
    return false;
  }
  const trimmed = sender.trim();
  return PLAIN_EMAIL_REGEX.test(trimmed) || SENDER_WITH_NAME_REGEX.test(trimmed);
}

export function maskEmailForLog(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 1) {
    return '***';
  }
  const domain = trimmed.slice(atIndex + 1);
  return `${trimmed[0]}***@${domain}`;
}

export function validateEmailRuntimeConfig(config: EmailRuntimeConfig): string | null {
  if (!config.enabled) {
    return 'Email delivery is disabled (EMAIL_ENABLED=false)';
  }
  if (!config.apiKey || /[\r\n\0\s]/.test(config.apiKey) || config.apiKey.length < 10) {
    return 'EMAIL_API_KEY is missing or malformed';
  }
  if (!isValidSenderHeader(config.fromEmail)) {
    return 'EMAIL_FROM is missing or invalid';
  }
  if (!isValidPlainEmail(config.notificationReceiverEmail)) {
    return 'NOTIFICATION_RECEIVER_EMAIL is missing or invalid';
  }
  if (!isValidPlainEmail(config.replyToEmail)) {
    return 'EMAIL_REPLY_TO is missing or invalid';
  }
  if (!isValidPlainEmail(config.hrNotificationEmail)) {
    return 'HR_NOTIFICATION_EMAIL is missing or invalid';
  }
  return null;
}

function getDefaultRuntimeConfig(): EmailRuntimeConfig {
  return {
    enabled: env.EMAIL_ENABLED,
    apiKey: env.EMAIL_API_KEY,
    fromEmail: env.EMAIL_FROM,
    notificationReceiverEmail: env.NOTIFICATION_RECEIVER_EMAIL || OFFICIAL_CONTACT_EMAIL,
    replyToEmail: env.EMAIL_REPLY_TO || OFFICIAL_CONTACT_EMAIL,
    hrNotificationEmail: env.HR_NOTIFICATION_EMAIL || OFFICIAL_CONTACT_EMAIL,
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    maxRetries: DEFAULT_MAX_RETRIES,
    retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class EmailService {
  private readonly configOverride?: EmailRuntimeConfig;

  constructor(configOverride?: EmailRuntimeConfig) {
    this.configOverride = configOverride;
  }

  private getConfig(): EmailRuntimeConfig {
    return this.configOverride ?? getDefaultRuntimeConfig();
  }

  /**
   * Dispatches a single transactional email via Resend HTTPS API (`POST /emails`).
   * Never reports accepted=true unless Resend returns a 2xx response with a valid message `id`.
   */
  async sendEmail(options: SendEmailOptions): Promise<EmailSendResult> {
    if (!this.configOverride && env.EMAIL_CONFIG_ERROR) {
      logger.warn(`[EMAIL SERVICE]: Delivery isolated due to startup configuration diagnostic: ${env.EMAIL_CONFIG_ERROR}`);
      return {
        status: 'INVALID_CONFIG',
        accepted: false,
        retryable: false,
        error: env.EMAIL_CONFIG_ERROR,
      };
    }

    const config = this.getConfig();

    if (!config.enabled) {
      logger.info('[EMAIL SERVICE]: Delivery skipped because EMAIL_ENABLED=false');
      return {
        status: 'DISABLED',
        accepted: false,
        retryable: false,
        error: 'Email delivery is disabled (EMAIL_ENABLED=false)',
      };
    }

    const configError = validateEmailRuntimeConfig(config);
    if (configError) {
      logger.warn(`[EMAIL SERVICE]: Invalid email configuration: ${configError}`);
      return {
        status: 'INVALID_CONFIG',
        accepted: false,
        retryable: false,
        error: configError,
      };
    }

    const fromHeader = (options.from ?? config.fromEmail).trim();
    if (!isValidSenderHeader(fromHeader)) {
      return {
        status: 'INVALID_CONFIG',
        accepted: false,
        retryable: false,
        error: 'Sender address is invalid or contains prohibited control characters',
      };
    }

    const recipients = (Array.isArray(options.to) ? options.to : [options.to]).map((addr) =>
      addr.trim()
    );
    if (recipients.length === 0 || recipients.some((addr) => !isValidPlainEmail(addr))) {
      return {
        status: 'INVALID_CONFIG',
        accepted: false,
        retryable: false,
        error: 'One or more recipient email addresses are invalid',
      };
    }

    const replyTo = options.replyTo ? options.replyTo.trim() : config.replyToEmail;
    if (replyTo && !isValidPlainEmail(replyTo)) {
      return {
        status: 'INVALID_CONFIG',
        accepted: false,
        retryable: false,
        error: 'Reply-To email address is invalid',
      };
    }

    if (!options.subject || /[\r\n\0]/.test(options.subject)) {
      return {
        status: 'INVALID_CONFIG',
        accepted: false,
        retryable: false,
        error: 'Email subject is empty or contains prohibited header control characters',
      };
    }

    const safeSubject = sanitizeSingleLine(options.subject);
    const idempotencyKey = normalizeIdempotencyKey(options.idempotencyKey);

    const timeoutMs = config.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    // Only retry uncertain transport/429/5xx outcomes when an explicit Idempotency-Key guarantees dedup on Resend
    const maxAttempts = idempotencyKey ? 1 + Math.max(0, config.maxRetries ?? DEFAULT_MAX_RETRIES) : 1;
    const retryDelayMs = config.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    const maxRetryDelayMs = config.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;

    const payloadBody = JSON.stringify({
      from: fromHeader,
      to: recipients,
      subject: safeSubject,
      html: options.html,
      text: options.text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    });

    const maskedRecipients = recipients.map(maskEmailForLog).join(', ');
    let lastResult: EmailSendResult = {
      status: 'UNKNOWN',
      accepted: false,
      retryable: false,
      error: 'Email dispatch did not complete',
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
          'User-Agent': 'kalka-backend/1.0',
        };
        if (idempotencyKey) {
          headers['Idempotency-Key'] = idempotencyKey;
        }

        const response = await fetch(RESEND_EMAILS_ENDPOINT, {
          method: 'POST',
          headers,
          body: payloadBody,
          signal: controller.signal,
        });

        clearTimeout(timeoutHandle);

        let parsedBody: unknown = null;
        try {
          parsedBody = await response.json();
        } catch {
          parsedBody = null;
        }

        if (response.ok) {
          const messageId =
            parsedBody &&
            typeof parsedBody === 'object' &&
            'id' in parsedBody &&
            typeof (parsedBody as { id: unknown }).id === 'string' &&
            (parsedBody as { id: string }).id.trim().length > 0
              ? (parsedBody as { id: string }).id.trim()
              : undefined;

          if (!messageId) {
            logger.warn(
              `[EMAIL SERVICE]: Provider returned ${response.status} without a valid message id for ${maskedRecipients}`
            );
            return {
              status: 'UNKNOWN',
              accepted: false,
              statusCode: response.status,
              retryable: false,
              error: 'Provider returned a 2xx response without a valid message ID',
            };
          }

          logger.info(
            `[EMAIL SERVICE]: Provider accepted email (id=${messageId}, recipient=${maskedRecipients})`
          );
          return {
            status: 'ACCEPTED',
            accepted: true,
            messageId,
            statusCode: response.status,
            retryable: false,
          };
        }

        const providerError =
          parsedBody &&
          typeof parsedBody === 'object' &&
          'message' in parsedBody &&
          typeof (parsedBody as { message: unknown }).message === 'string'
            ? sanitizeSingleLine((parsedBody as { message: string }).message)
            : `Provider HTTP ${response.status}`;

        if (response.status >= 500) {
          lastResult = {
            status: 'UNKNOWN',
            accepted: false,
            statusCode: response.status,
            retryable: true,
            error: providerError,
          };
        } else {
          const isRateLimited = response.status === 429;
          lastResult = {
            status: 'REJECTED',
            accepted: false,
            statusCode: response.status,
            retryable: isRateLimited,
            error: providerError,
          };
        }

        logger.warn(
          `[EMAIL SERVICE]: Provider rejected or failed (status=${response.status}, outcome=${lastResult.status}, attempt=${attempt}/${maxAttempts}, recipient=${maskedRecipients})`
        );

        const retryAfterMs = parseRetryAfterMs(response.headers?.get?.('retry-after'));
        if (!lastResult.retryable || attempt >= maxAttempts) {
          return lastResult;
        }
        if (retryAfterMs !== null && retryAfterMs > maxRetryDelayMs) {
          logger.warn(
            `[EMAIL SERVICE]: Retry-After (${retryAfterMs}ms) exceeds bounded retry ceiling (${maxRetryDelayMs}ms); skipping retry`
          );
          return lastResult;
        }

        const waitMs = Math.min(maxRetryDelayMs, Math.max(retryDelayMs * attempt, retryAfterMs ?? 0));
        await sleep(waitMs);
        continue;
      } catch (err) {
        clearTimeout(timeoutHandle);
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const reason = isAbort
          ? `Provider request timed out after ${timeoutMs}ms`
          : err instanceof Error
          ? err.message
          : 'Network failure during provider request';

        lastResult = {
          status: 'NETWORK_OR_TIMEOUT',
          accepted: false,
          retryable: true,
          error: reason,
        };

        logger.warn(
          `[EMAIL SERVICE]: Transport error (attempt=${attempt}/${maxAttempts}, recipient=${maskedRecipients}): ${reason}`
        );

        if (attempt >= maxAttempts) {
          return lastResult;
        }
      }

      await sleep(Math.min(maxRetryDelayMs, retryDelayMs * attempt));
    }

    return lastResult;
  }

  /**
   * Independently dispatches admin alert and visitor acknowledgement emails.
   * Neither email's failure can mask or suppress the other.
   */
  async dispatchLeadNotifications(payload: LeadNotificationPayload): Promise<LeadNotificationReport> {
    const config = this.getConfig();
    const refSegment = payload.referenceId ? sanitizeSingleLine(payload.referenceId) : undefined;

    const adminMail = buildAdminLeadNotification(payload);
    const visitorMail = buildVisitorAcknowledgement(payload, config.replyToEmail);

    const [adminOutcome, visitorOutcome] = await Promise.allSettled([
      this.sendEmail({
        to: config.notificationReceiverEmail,
        subject: adminMail.subject,
        html: adminMail.html,
        text: adminMail.text,
        from: config.fromEmail,
        replyTo: payload.email,
        idempotencyKey: refSegment ? `lead-admin-${refSegment}` : undefined,
      }),
      this.sendEmail({
        to: payload.email,
        subject: visitorMail.subject,
        html: visitorMail.html,
        text: visitorMail.text,
        from: config.fromEmail,
        replyTo: config.replyToEmail,
        idempotencyKey: refSegment ? `lead-visitor-${refSegment}` : undefined,
      }),
    ]);

    const adminNotification: EmailSendResult =
      adminOutcome.status === 'fulfilled'
        ? adminOutcome.value
        : {
            status: 'NETWORK_OR_TIMEOUT',
            accepted: false,
            error:
              adminOutcome.reason instanceof Error
                ? adminOutcome.reason.message
                : 'Admin notification failed',
          };

    const visitorAcknowledgement: EmailSendResult =
      visitorOutcome.status === 'fulfilled'
        ? visitorOutcome.value
        : {
            status: 'NETWORK_OR_TIMEOUT',
            accepted: false,
            error:
              visitorOutcome.reason instanceof Error
                ? visitorOutcome.reason.message
                : 'Visitor acknowledgement failed',
          };

    return { adminNotification, visitorAcknowledgement };
  }

  /**
   * Fail-safe public contact notification entry point.
   * Under NO circumstances throws or disrupts lead persistence.
   */
  async notifyNewLead(payload: LeadNotificationPayload): Promise<void> {
    try {
      await this.dispatchLeadNotifications(payload);
    } catch (err) {
      logger.warn('[EMAIL SERVICE]: Non-fatal notification error during lead dispatch:', err);
    }
  }

  /**
   * Dispatches HR notification and candidate confirmation independently for a persisted career application.
   */
  async dispatchCareerApplicationNotifications(
    payload: CareerApplicationNotificationPayload
  ): Promise<CareerApplicationNotificationReport> {
    const config = this.getConfig();
    const hrMail = buildCareerApplicationNotification({
      applicationReferenceId: payload.applicationReferenceId,
      roleTitle: payload.roleTitle,
      department: payload.department,
      fullName: payload.fullName,
      submittedAt: payload.submittedAt,
      adminPortalUrl: payload.adminPortalUrl,
    });
    const candidateMail = buildCandidateApplicationAcknowledgement(payload, config.replyToEmail);
    const refSegment = payload.applicationReferenceId
      ? sanitizeSingleLine(payload.applicationReferenceId)
      : undefined;

    const hrPromise = this.sendEmail({
      to: config.hrNotificationEmail,
      subject: hrMail.subject,
      html: hrMail.html,
      text: hrMail.text,
      from: config.fromEmail,
      replyTo: config.replyToEmail,
      idempotencyKey: refSegment ? `career-hr-${refSegment}` : undefined,
    });

    const candidatePromise = payload.email
      ? this.sendEmail({
          to: payload.email,
          subject: candidateMail.subject,
          html: candidateMail.html,
          text: candidateMail.text,
          from: config.fromEmail,
          replyTo: config.replyToEmail,
          idempotencyKey: refSegment ? `career-candidate-${refSegment}` : undefined,
        })
      : Promise.resolve<EmailSendResult>({
          status: 'INVALID_CONFIG',
          accepted: false,
          error: 'Candidate email address missing',
        });

    const [hrOutcome, candidateOutcome] = await Promise.allSettled([hrPromise, candidatePromise]);

    const hrNotification: EmailSendResult =
      hrOutcome.status === 'fulfilled'
        ? hrOutcome.value
        : {
            status: 'NETWORK_OR_TIMEOUT',
            accepted: false,
            error:
              hrOutcome.reason instanceof Error
                ? hrOutcome.reason.message
                : 'HR notification failed',
          };

    const candidateAcknowledgement: EmailSendResult =
      candidateOutcome.status === 'fulfilled'
        ? candidateOutcome.value
        : {
            status: 'NETWORK_OR_TIMEOUT',
            accepted: false,
            error:
              candidateOutcome.reason instanceof Error
                ? candidateOutcome.reason.message
                : 'Candidate acknowledgement failed',
          };

    return { hrNotification, candidateAcknowledgement };
  }

  /**
   * Fail-safe career application notification entry point. Never throws or blocks DB persistence.
   */
  async notifyNewCareerApplication(payload: CareerApplicationNotificationPayload): Promise<void> {
    try {
      await this.dispatchCareerApplicationNotifications(payload);
    } catch (err) {
      logger.warn('[EMAIL SERVICE]: Non-fatal notification error during career dispatch:', err);
    }
  }

  /**
   * Prepared single HR notification dispatcher (kept backwards compatible).
   */
  async notifyCareerApplication(
    payload: CareerApplicationNotificationPayload
  ): Promise<EmailSendResult> {
    const config = this.getConfig();
    const mail = buildCareerApplicationNotification(payload);
    const refSegment = payload.applicationReferenceId
      ? sanitizeSingleLine(payload.applicationReferenceId)
      : undefined;

    return this.sendEmail({
      to: config.hrNotificationEmail,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      from: config.fromEmail,
      replyTo: payload.email || config.replyToEmail,
      idempotencyKey: refSegment ? `career-hr-${refSegment}` : undefined,
    });
  }
}

export const emailService = new EmailService();
