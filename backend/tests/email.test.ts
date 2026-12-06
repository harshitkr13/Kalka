/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  EmailService,
  maskEmailForLog,
  normalizeIdempotencyKey,
  parseRetryAfterMs,
  validateEmailRuntimeConfig,
} from '../src/services/email/email.service';
import {
  buildAdminLeadNotification,
  buildCareerApplicationNotification,
  buildVisitorAcknowledgement,
  OFFICIAL_CONTACT_EMAIL,
} from '../src/services/email/email.templates';
import { EmailRuntimeConfig, LeadNotificationPayload } from '../src/services/email/email.types';
import { envSchema, parseEnvWithEmailIsolation } from '../src/config/env';
import { logger } from '../src/utils/logger';

function createValidConfig(overrides: Partial<EmailRuntimeConfig> = {}): EmailRuntimeConfig {
  return {
    enabled: true,
    apiKey: 're_test_mock_api_key_1234567890',
    fromEmail: 'Kalka Co. Media Consultancy <notifications@kalkaco.com>',
    notificationReceiverEmail: 'kalkacomediaconsultancy@gmail.com',
    replyToEmail: 'kalkacomediaconsultancy@gmail.com',
    hrNotificationEmail: 'hr@kalkaco.com',
    timeoutMs: 2000,
    maxRetries: 1,
    retryDelayMs: 5,
    ...overrides,
  };
}

function createSampleLead(overrides: Partial<LeadNotificationPayload> = {}): LeadNotificationPayload {
  return {
    referenceId: '507f1f77bcf86cd799439055',
    fullName: 'Ananya Sharma',
    email: 'ananya@enterprise.in',
    phone: '+91 98100 00001',
    whatsapp: '+91 98100 00001',
    company: 'Apex Infrastructure Ltd',
    designation: 'VP Corporate Affairs',
    enquiryType: 'SERVICE',
    service: 'Crisis Communications',
    industry: 'Infrastructure',
    urgency: 'priority',
    message: 'Requesting strategic counsel for upcoming stakeholder announcement.',
    source: 'CONTACT_FORM',
    sourcePage: '/contact',
    createdAt: new Date('2026-11-26T12:00:00.000Z'),
    ...overrides,
  };
}

describe('Phase 2C — Transactional Email Service (Resend) & Secure Templates', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('Environment & Runtime Configuration Validation', () => {
    it('should default EMAIL_ENABLED=false and use kalkacomediaconsultancy@gmail.com defaults', () => {
      const parsed = envSchema.safeParse({
        MONGODB_URI: 'mongodb://localhost:27017/test',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        SESSION_SECRET: 'a_very_long_test_session_secret_value_min_32_chars',
        EMAIL_ENABLED: 'false',
        EMAIL_API_KEY: '',
        EMAIL_FROM: '',
        NOTIFICATION_RECEIVER_EMAIL: '',
        EMAIL_REPLY_TO: '',
        HR_NOTIFICATION_EMAIL: '',
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.EMAIL_ENABLED).toBe(false);
        expect(parsed.data.NOTIFICATION_RECEIVER_EMAIL).toBe(OFFICIAL_CONTACT_EMAIL);
        expect(parsed.data.EMAIL_REPLY_TO).toBe(OFFICIAL_CONTACT_EMAIL);
        expect(parsed.data.HR_NOTIFICATION_EMAIL).toBe(OFFICIAL_CONTACT_EMAIL);
      }
    });

    it('should reject EMAIL_ENABLED=true when API key or EMAIL_FROM is missing or malformed', () => {
      const missingCreds = envSchema.safeParse({
        MONGODB_URI: 'mongodb://localhost:27017/test',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        SESSION_SECRET: 'a_very_long_test_session_secret_value_min_32_chars',
        EMAIL_ENABLED: 'true',
        EMAIL_API_KEY: '',
        EMAIL_FROM: 'invalid-sender',
      });

      expect(missingCreds.success).toBe(false);
      if (!missingCreds.success) {
        const fields = missingCreds.error.issues.map((i) => i.path.join('.'));
        expect(fields).toContain('EMAIL_API_KEY');
        expect(fields).toContain('EMAIL_FROM');
      }

      const validEnabled = envSchema.safeParse({
        MONGODB_URI: 'mongodb://localhost:27017/test',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        SESSION_SECRET: 'a_very_long_test_session_secret_value_min_32_chars',
        EMAIL_ENABLED: 'true',
        EMAIL_API_KEY: 're_test_valid_api_key_value',
        EMAIL_FROM: 'Kalka Co. Media Consultancy <notifications@kalkaco.com>',
        NOTIFICATION_RECEIVER_EMAIL: 'kalkacomediaconsultancy@gmail.com',
        EMAIL_REPLY_TO: 'kalkacomediaconsultancy@gmail.com',
        HR_NOTIFICATION_EMAIL: 'kalkacomediaconsultancy@gmail.com',
      });
      expect(validEnabled.success).toBe(true);
    });

    it('should return DISABLED without calling fetch or generating fake message IDs when EMAIL_ENABLED=false', async () => {
      const fetchSpy = vi.fn();
      global.fetch = fetchSpy as any;

      const service = new EmailService(createValidConfig({ enabled: false }));
      const result = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Test Subject',
        html: '<p>Hello</p>',
        text: 'Hello',
      });

      expect(result.status).toBe('DISABLED');
      expect(result.accepted).toBe(false);
      expect(result.messageId).toBeUndefined();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('should return INVALID_CONFIG without calling fetch for missing key, bad recipient, or header injection', async () => {
      const fetchSpy = vi.fn();
      global.fetch = fetchSpy as any;

      expect(validateEmailRuntimeConfig(createValidConfig({ apiKey: '' }))).toMatch(/EMAIL_API_KEY/);

      const invalidService = new EmailService(createValidConfig({ fromEmail: 'bad-from' }));
      const res1 = await invalidService.sendEmail({
        to: 'visitor@example.com',
        subject: 'Hello',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(res1.status).toBe('INVALID_CONFIG');
      expect(res1.accepted).toBe(false);

      const validService = new EmailService(createValidConfig());
      const badRecipient = await validService.sendEmail({
        to: 'not-an-email',
        subject: 'Hello',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(badRecipient.status).toBe('INVALID_CONFIG');

      const crlfSubject = await validService.sendEmail({
        to: 'visitor@example.com',
        subject: 'Hello\r\nBcc: attacker@evil.com',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(crlfSubject.status).toBe('INVALID_CONFIG');
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('Resend Provider Integration & Failure Taxonomy', () => {
    it('should dispatch exact Resend API contract and return ACCEPTED with provider messageId', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 're_msg_01JXYZ' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      global.fetch = fetchMock as any;

      const service = new EmailService(createValidConfig());
      const result = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Consultation Inquiry',
        html: '<p>Test</p>',
        text: 'Test',
        replyTo: 'kalkacomediaconsultancy@gmail.com',
        idempotencyKey: 'lead-visitor-123',
      });

      expect(result).toEqual({
        status: 'ACCEPTED',
        accepted: true,
        messageId: 're_msg_01JXYZ',
        statusCode: 201,
        retryable: false,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.resend.com/emails');
      expect(init.method).toBe('POST');
      expect(init.headers).toMatchObject({
        Authorization: 'Bearer re_test_mock_api_key_1234567890',
        'Content-Type': 'application/json',
        'User-Agent': 'kalka-backend/1.0',
        'Idempotency-Key': 'lead-visitor-123',
      });

      const sentPayload = JSON.parse(init.body);
      expect(sentPayload).toEqual({
        from: 'Kalka Co. Media Consultancy <notifications@kalkaco.com>',
        to: ['visitor@example.com'],
        subject: 'Consultation Inquiry',
        html: '<p>Test</p>',
        text: 'Test',
        reply_to: 'kalkacomediaconsultancy@gmail.com',
      });
    });

    it('should return REJECTED without retrying on invalid API credentials (401 / 403)', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'API key is invalid', statusCode: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      global.fetch = fetchMock as any;

      const service = new EmailService(createValidConfig());
      const result = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Test',
        html: '<p>Test</p>',
        text: 'Test',
        idempotencyKey: 'key-401',
      });

      expect(result.status).toBe('REJECTED');
      expect(result.accepted).toBe(false);
      expect(result.statusCode).toBe(401);
      expect(result.retryable).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('should handle provider rate limiting (429) and perform bounded idempotent retry', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ id: 're_retry_ok' }), { status: 200 })
        );
      global.fetch = fetchMock as any;

      const service = new EmailService(createValidConfig({ maxRetries: 1 }));
      const retried = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Rate limited test',
        html: '<p>Hi</p>',
        text: 'Hi',
        idempotencyKey: 'lead-429-idempotent',
      });

      expect(retried.status).toBe('ACCEPTED');
      expect(retried.messageId).toBe('re_retry_ok');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[0][1].headers['Idempotency-Key']).toBe('lead-429-idempotent');
      expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe('lead-429-idempotent');
      expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body);

      // Without idempotency key, must NOT retry uncertain calls
      const noRetryMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 })
      );
      global.fetch = noRetryMock as any;
      const nonIdempotent = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'No idempotency',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(nonIdempotent.status).toBe('REJECTED');
      expect(nonIdempotent.statusCode).toBe(429);
      expect(noRetryMock).toHaveBeenCalledTimes(1);
    });

    it('should stop cleanly on retry exhaustion and bound Retry-After wait times', async () => {
      const exhaustMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Server unavailable' }), { status: 503 })
      );
      global.fetch = exhaustMock as any;

      const service = new EmailService(createValidConfig({ maxRetries: 1, retryDelayMs: 5 }));
      const exhausted = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Exhausted retries',
        html: '<p>Hi</p>',
        text: 'Hi',
        idempotencyKey: 'lead-exhaust-503',
      });

      expect(exhausted.status).toBe('UNKNOWN');
      expect(exhausted.accepted).toBe(false);
      expect(exhausted.statusCode).toBe(503);
      expect(exhaustMock).toHaveBeenCalledTimes(2);

      // Oversized Retry-After exceeding bounded ceiling must skip retry immediately
      const longWaitMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Rate limited' }), {
          status: 429,
          headers: { 'Retry-After': '120' },
        })
      );
      global.fetch = longWaitMock as any;

      const boundedService = new EmailService(
        createValidConfig({ maxRetries: 1, retryDelayMs: 5, maxRetryDelayMs: 500 })
      );
      const boundedRes = await boundedService.sendEmail({
        to: 'visitor@example.com',
        subject: 'Bounded retry ceiling',
        html: '<p>Hi</p>',
        text: 'Hi',
        idempotencyKey: 'lead-429-long-wait',
      });

      expect(boundedRes.status).toBe('REJECTED');
      expect(boundedRes.statusCode).toBe(429);
      expect(longWaitMock).toHaveBeenCalledTimes(1);
      expect(parseRetryAfterMs('2')).toBe(2000);
    });

    it('should prevent collisions when normalizing >256-character idempotency keys', () => {
      const prefix = 'x'.repeat(270);
      const k1 = normalizeIdempotencyKey(`${prefix}-admin-001`);
      const k2 = normalizeIdempotencyKey(`${prefix}-admin-002`);
      expect(k1).toBeDefined();
      expect(k2).toBeDefined();
      expect(k1!.length).toBeLessThanOrEqual(256);
      expect(k2!.length).toBeLessThanOrEqual(256);
      expect(k1).not.toBe(k2);
    });

    it('should return NETWORK_OR_TIMEOUT when provider request exceeds timeout', async () => {
      const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      });
      global.fetch = fetchMock as any;

      const service = new EmailService(createValidConfig({ timeoutMs: 20, maxRetries: 0 }));
      const result = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Timeout Test',
        html: '<p>Hi</p>',
        text: 'Hi',
      });

      expect(result.status).toBe('NETWORK_OR_TIMEOUT');
      expect(result.accepted).toBe(false);
      expect(result.retryable).toBe(true);
      expect(result.messageId).toBeUndefined();
    });

    it('should return UNKNOWN on 5xx server errors or malformed/missing-id 2xx provider responses', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Internal provider error' }), { status: 503 })
      ) as any;

      const service = new EmailService(createValidConfig({ maxRetries: 0 }));
      const serverErr = await service.sendEmail({
        to: 'visitor@example.com',
        subject: '503 Test',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(serverErr.status).toBe('UNKNOWN');
      expect(serverErr.accepted).toBe(false);
      expect(serverErr.statusCode).toBe(503);

      // 200 OK with malformed non-JSON body or missing id must NOT report accepted=true
      global.fetch = vi.fn().mockResolvedValue(new Response('not-json', { status: 200 })) as any;
      const malformedRes = await service.sendEmail({
        to: 'visitor@example.com',
        subject: 'Malformed Test',
        html: '<p>Hi</p>',
        text: 'Hi',
      });
      expect(malformedRes.status).toBe('UNKNOWN');
      expect(malformedRes.accepted).toBe(false);
      expect(malformedRes.messageId).toBeUndefined();
    });
  });

  describe('Templates, HTML Escaping, Plain-Text & Security', () => {
    it('should HTML-escape user-supplied content, sanitize header lines, include reference ID, and generate plain-text', () => {
      const xssLead = createSampleLead({
        fullName: '<script>alert("xss")</script>\r\nBcc: evil@attacker.com',
        email: 'bad?bcc=evil@attacker.com@example.com',
        company: 'Acme & "Partners" <Corp>',
        message: 'Urgent <b>brief</b>\0 with "quotes" & payload <img src=x onerror=alert(1)>',
      });

      const adminMail = buildAdminLeadNotification(xssLead);
      expect(adminMail.subject).not.toMatch(/[\r\n\0]/);
      expect(adminMail.subject).toContain('507f1f77bcf86cd799439055');
      expect(adminMail.html).not.toContain('<script>');
      expect(adminMail.html).not.toContain('<img src=x');
      expect(adminMail.html).not.toContain('\0');
      expect(adminMail.html).not.toContain('href="mailto:bad?bcc=');
      expect(adminMail.text).not.toContain('\0');
      expect(adminMail.html).toContain('&lt;script&gt;');
      expect(adminMail.html).toContain('Acme &amp; &quot;Partners&quot; &lt;Corp&gt;');
      expect(adminMail.html).toContain('507f1f77bcf86cd799439055');
      expect(adminMail.text).toContain('Reference ID:  507f1f77bcf86cd799439055');
      expect(adminMail.text).toContain('Crisis Communications');

      const visitorMail = buildVisitorAcknowledgement(xssLead, 'kalkacomediaconsultancy@gmail.com');
      expect(visitorMail.html).not.toContain('<script>');
      expect(visitorMail.html).toContain('507f1f77bcf86cd799439055');
      expect(visitorMail.html).toContain('kalkacomediaconsultancy@gmail.com');
      expect(visitorMail.text).toContain('kalkacomediaconsultancy@gmail.com');
      // Must NOT promise an unapproved response SLA deadline
      expect(visitorMail.html).not.toContain('24 business hours');
      expect(visitorMail.text).not.toContain('24 business hours');
    });

    it('should prepare Career application template cleanly and strip unsafe javascript: links', () => {
      const mail = buildCareerApplicationNotification({
        applicationReferenceId: 'career-app-001',
        roleTitle: 'Senior Crisis Strategist',
        department: 'Crisis Advisory',
        fullName: 'Rohan <b>Verma</b>',
        email: 'rohan@example.com',
        phone: '+91 99999 00000',
        linkedinUrl: 'javascript:alert(1)',
        portfolioUrl: 'https://example.com/portfolio',
        coverNote: 'Experienced advisor <script>x</script>',
        submittedAt: new Date('2026-11-26T12:00:00.000Z'),
      });

      expect(mail.subject).toContain('Senior Crisis Strategist');
      expect(mail.html).not.toContain('javascript:');
      expect(mail.html).not.toContain('<script>');
      expect(mail.html).toContain('https://example.com/portfolio');
      expect(mail.text).toContain('Reference ID: career-app-001');
    });
  });

  describe('Independent Lead & Career Notification Dispatch + Log Redaction', () => {
    it('should route admin and visitor emails with distinct Reply-To & independent outcomes', async () => {
      const fetchMock = vi
        .fn()
        // First call (admin notification) fails with 500
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Server error' }), { status: 500 }))
        // Second call (visitor acknowledgement) succeeds
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: 're_visitor_ok' }), { status: 201 }));

      global.fetch = fetchMock as any;

      const service = new EmailService(createValidConfig({ maxRetries: 0 }));
      const report = await service.dispatchLeadNotifications(createSampleLead());

      expect(report.adminNotification.status).toBe('UNKNOWN');
      expect(report.adminNotification.accepted).toBe(false);
      expect(report.visitorAcknowledgement.status).toBe('ACCEPTED');
      expect(report.visitorAcknowledgement.accepted).toBe(true);
      expect(report.visitorAcknowledgement.messageId).toBe('re_visitor_ok');

      const adminReq = JSON.parse(fetchMock.mock.calls[0][1].body);
      const visitorReq = JSON.parse(fetchMock.mock.calls[1][1].body);

      expect(adminReq.to).toEqual(['kalkacomediaconsultancy@gmail.com']);
      expect(adminReq.reply_to).toBe('ananya@enterprise.in');
      expect(fetchMock.mock.calls[0][1].headers['Idempotency-Key']).toBe('lead-admin-507f1f77bcf86cd799439055');

      expect(visitorReq.to).toEqual(['ananya@enterprise.in']);
      expect(visitorReq.reply_to).toBe('kalkacomediaconsultancy@gmail.com');
      expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe('lead-visitor-507f1f77bcf86cd799439055');

      // Symmetric check: admin succeeds while visitor fails (e.g. 422 rejected)
      const reverseMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: 're_admin_ok' }), { status: 201 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Invalid domain' }), { status: 422 }));
      global.fetch = reverseMock as any;

      const reverseReport = await service.dispatchLeadNotifications(createSampleLead());
      expect(reverseReport.adminNotification.status).toBe('ACCEPTED');
      expect(reverseReport.adminNotification.accepted).toBe(true);
      expect(reverseReport.visitorAcknowledgement.status).toBe('REJECTED');
      expect(reverseReport.visitorAcknowledgement.accepted).toBe(false);
    });

    it('should dispatch prepared HR career notification to HR_NOTIFICATION_EMAIL', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 're_career_hr_1' }), { status: 201 })
      );
      global.fetch = fetchMock as any;

      const service = new EmailService(createValidConfig({ hrNotificationEmail: 'talent@kalkaco.com' }));
      const res = await service.notifyCareerApplication({
        applicationReferenceId: 'app-99',
        roleTitle: 'Media Analyst',
        fullName: 'Meera Nair',
        email: 'meera@example.com',
        phone: '+91 98000 11111',
        submittedAt: new Date(),
      });

      expect(res.accepted).toBe(true);
      expect(res.messageId).toBe('re_career_hr_1');
      const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(sent.to).toEqual(['talent@kalkaco.com']);
      expect(sent.reply_to).toBe('meera@example.com');
    });

    it('should never log API keys, full email addresses, or message contents', async () => {
      const infoSpy = vi.spyOn(logger, 'info');
      const warnSpy = vi.spyOn(logger, 'warn');

      global.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 're_safe_1' }), { status: 201 })
      ) as any;

      const secretKey = 're_super_secret_api_key_999999';
      const service = new EmailService(createValidConfig({ apiKey: secretKey }));
      await service.sendEmail({
        to: 'confidential.prospect@enterprise.in',
        subject: 'Confidential Subject',
        html: '<p>Sensitive brief text here</p>',
        text: 'Sensitive brief text here',
      });

      const loggedText = [...infoSpy.mock.calls, ...warnSpy.mock.calls]
        .map((args) => args.join(' '))
        .join('\n');

      expect(loggedText).not.toContain(secretKey);
      expect(loggedText).not.toContain('confidential.prospect@enterprise.in');
      expect(loggedText).not.toContain('Sensitive brief text here');
      expect(maskEmailForLog('ananya@enterprise.in')).toBe('a***@enterprise.in');
    });

    it('isolates invalid EMAIL_ENABLED=true or malformed email env config at feature boundary without crashing backend startup', () => {
      const secretToken = 're_invalid_key_value_should_never_leak';
      const isolated = parseEnvWithEmailIsolation({
        MONGODB_URI: 'mongodb://localhost:27017/test',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        SESSION_SECRET: 'a_very_long_test_session_secret_value_min_32_chars',
        EMAIL_ENABLED: 'true',
        EMAIL_API_KEY: secretToken,
        EMAIL_FROM: 'malformed-sender',
        NOTIFICATION_RECEIVER_EMAIL: 'not-an-email',
      });

      expect(isolated.success).toBe(true);
      expect(isolated.data?.EMAIL_ENABLED).toBe(false);
      expect(isolated.data?.EMAIL_API_KEY).toBe('');
      expect(isolated.isolatedEmailError).toBeDefined();
      expect(isolated.isolatedEmailError).not.toContain(secretToken);

      const fatal = parseEnvWithEmailIsolation({
        MONGODB_URI: '',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        SESSION_SECRET: 'short',
        EMAIL_ENABLED: 'true',
        EMAIL_API_KEY: '',
      });

      expect(fatal.success).toBe(false);
    });
  });
});
