/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { Career } from '../src/models/Career';
import { CareerApplication } from '../src/models/CareerApplication';
import { emailService, EmailService } from '../src/services/email/email.service';
import { EmailRuntimeConfig } from '../src/services/email/email.types';
import { envSchema } from '../src/config/env';
import {
  MAX_RESUME_DOWNLOAD_BYTES,
  MAX_RESUME_SIZE_BYTES,
  R2S3ResumeStorageProvider,
  resumeStorageService,
  sanitizePdfFilename,
} from '../src/services/storage/resumeStorage.service';
import { AppError } from '../src/utils/appError';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';

function createValidPdfBuffer(label = 'Kalka Candidate CV'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Title (${label}) >>\nendobj\n%%EOF\n`,
    'latin1'
  );
}

function createEmailConfig(overrides: Partial<EmailRuntimeConfig> = {}): EmailRuntimeConfig {
  return {
    enabled: true,
    apiKey: 're_test_mock_api_key_phase2d',
    fromEmail: 'Kalka Co. Media Consultancy <notifications@kalkaco.com>',
    notificationReceiverEmail: 'kalkacomediaconsultancy@gmail.com',
    replyToEmail: 'kalkacomediaconsultancy@gmail.com',
    hrNotificationEmail: 'kalkacomediaconsultancy@gmail.com',
    timeoutMs: 2000,
    maxRetries: 0,
    retryDelayMs: 5,
    ...overrides,
  };
}

describe('Phase 2D — Career Applications, Private Resume Storage & Recruitment RBAC', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    const mem = resumeStorageService.getTestMemoryProvider();
    mem.clear();
    resumeStorageService.setProviderOverrideForTest(mem);
  });

  afterEach(() => {
    resumeStorageService.setProviderOverrideForTest(null);
    global.fetch = originalFetch;
  });

  const publishedCareer = {
    _id: '65f1a2b3c4d5e6f7a8b9c010',
    title: 'Senior Crisis Strategist',
    slug: 'senior-crisis-strategist',
    department: 'Crisis Advisory',
    location: 'New Delhi',
    employmentType: 'Full-time',
    experience: '5+ Years',
    status: 'published',
    active: true,
  };

  describe('Public Career Application Submission (POST /api/careers/:slug/apply)', () => {
    it('should validate, store private PDF, persist application with sanitized filename, and trigger notifications', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );

      let savedPayload: Record<string, any> | undefined;
      vi.spyOn(CareerApplication, 'create').mockImplementation(async (doc: any) => {
        savedPayload = doc;
        return {
          _id: '65f1a2b3c4d5e6f7a8b9c099',
          ...doc,
          createdAt: new Date('2026-11-27T01:00:00.000Z'),
        } as any;
      });

      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication').mockResolvedValue();

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Meera Kapoor')
        .field('email', 'Meera.Kapoor@Example.com')
        .field('phone', '+91 98100 11223')
        .field('relevantExperience', '6 years in crisis communications')
        .field('linkedinUrl', 'https://linkedin.com/in/meerakapoor')
        .field('coverNote', 'Experienced crisis communication advisor.')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), '../../secret/Meera_CV.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.applicationRef).toMatch(/^APP-\d{8}-[A-F0-9]{6}$/);
      expect(res.body.data.status).toBe('RECEIVED');
      expect(res.body.data.roleTitle).toBe('Senior Crisis Strategist');
      // Never expose private storage objectKey or resume provider internals publicly
      expect(JSON.stringify(res.body)).not.toContain('resumes/');
      expect(JSON.stringify(res.body)).not.toContain('objectKey');

      expect(savedPayload).toBeDefined();
      expect(savedPayload!.email).toBe('meera.kapoor@example.com');
      expect(savedPayload!.resume.originalFilename).toBe('Meera_CV.pdf');
      expect(savedPayload!.resume.mimeType).toBe('application/pdf');
      expect(savedPayload!.resume.objectKey).toMatch(/^resumes\/\d{4}\/\d{2}\//);
      expect(resumeStorageService.getTestMemoryProvider().hasObject(savedPayload!.resume.objectKey)).toBe(
        true
      );
      expect(emailSpy).toHaveBeenCalledTimes(1);
    });

    it('should reject invalid applicant fields or missing privacy acknowledgement with 422', async () => {
      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication');
      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'M')
        .field('email', 'not-valid')
        .field('phone', '12')
        .field('linkedinUrl', 'javascript:alert(1)')
        .field('privacyAcknowledged', 'false')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should trap honeypot spam without storing resume, saving record, or sending email', async () => {
      const createSpy = vi.spyOn(CareerApplication, 'create');
      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication');

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Spam Bot')
        .field('email', 'bot@spam.example')
        .field('phone', '+91 90000 00000')
        .field('privacyAcknowledged', 'true')
        .field('hp_website_url', 'https://spam-links.example')
        .attach('resume', createValidPdfBuffer(), 'spam.pdf');

      expect(res.status).toBe(200);
      expect(res.body.data.applicationRef).toBe('ACK-SIMULATED');
      expect(createSpy).not.toHaveBeenCalled();
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should return 404 for nonexistent or draft/unpublished roles without leaking draft details', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () =>
          ({
            lean: vi.fn().mockResolvedValue({
              ...publishedCareer,
              status: 'draft',
              title: 'Secret Unannounced Partner Role',
            }),
          }) as any
      );

      const res = await request(app)
        .post('/api/careers/secret-role/apply')
        .field('fullName', 'Candidate One')
        .field('email', 'one@example.com')
        .field('phone', '+91 98100 00001')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain('Secret Unannounced Partner Role');
    });

    it('should return 409 CAREER_CLOSED when applying to a closed role', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () =>
          ({
            lean: vi.fn().mockResolvedValue({
              ...publishedCareer,
              status: 'closed',
              active: false,
            }),
          }) as any
      );

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Candidate Two')
        .field('email', 'two@example.com')
        .field('phone', '+91 98100 00002')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CAREER_CLOSED');
    });

    it('should reject missing resume, non-PDF type, invalid PDF signature, and >5MB uploads', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );

      // Missing resume
      const missingRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'No File User')
        .field('email', 'nofile@example.com')
        .field('phone', '+91 98100 00003')
        .field('privacyAcknowledged', 'true');
      expect(missingRes.status).toBe(422);
      expect(missingRes.body.error.code).toBe('RESUME_REQUIRED');

      // Wrong extension / MIME
      const docxRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Docx User')
        .field('email', 'docx@example.com')
        .field('phone', '+91 98100 00004')
        .field('privacyAcknowledged', 'true')
        .attach('resume', Buffer.from('PK\x03\x04fake-docx'), {
          filename: 'resume.docx',
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
      expect(docxRes.status).toBe(422);
      expect(docxRes.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

      // Spoofed .pdf with executable/MZ signature
      const badSigRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Spoof User')
        .field('email', 'spoof@example.com')
        .field('phone', '+91 98100 00005')
        .field('privacyAcknowledged', 'true')
        .attach('resume', Buffer.from('MZ\x90\x00not-a-pdf'), {
          filename: 'malware.pdf',
          contentType: 'application/pdf',
        });
      expect(badSigRes.status).toBe(422);
      expect(badSigRes.body.error.code).toBe('INVALID_FILE_SIGNATURE');

      // Oversized > 5MB upload intercepted cleanly
      const hugeBuf = Buffer.alloc(MAX_RESUME_SIZE_BYTES + 1024, 0x20);
      const hugeRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Huge File User')
        .field('email', 'huge@example.com')
        .field('phone', '+91 98100 00006')
        .field('privacyAcknowledged', 'true')
        .attach('resume', hugeBuf, {
          filename: 'giant.pdf',
          contentType: 'application/pdf',
        });
      expect(hugeRes.status).toBe(413);
      expect(hugeRes.body.error.code).toBe('RESUME_TOO_LARGE');
    });

    it('should reject duplicate applications without uploading and suppress emails', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue({ _id: 'existing-app-id' }) }) as any
      );

      const putSpy = vi.spyOn(resumeStorageService.getTestMemoryProvider(), 'putObject');
      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication');

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Repeat Applicant')
        .field('email', 'repeat@example.com')
        .field('phone', '+91 98100 00007')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('DUPLICATE_APPLICATION');
      expect(putSpy).not.toHaveBeenCalled();
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should clean up uploaded resume when concurrent duplicate E11000 or DB write failure occurs', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );

      const mem = resumeStorageService.getTestMemoryProvider();
      const deleteSpy = vi.spyOn(mem, 'deleteObject');
      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication');

      // 1) Concurrent duplicate E11000 race
      const e11000 = Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
      vi.spyOn(CareerApplication, 'create').mockRejectedValueOnce(e11000);

      const raceRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Concurrent Candidate')
        .field('email', 'race@example.com')
        .field('phone', '+91 98100 00008')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'race.pdf');

      expect(raceRes.status).toBe(409);
      expect(raceRes.body.error.code).toBe('DUPLICATE_APPLICATION');
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(emailSpy).not.toHaveBeenCalled();

      // 2) Generic DB failure after storage upload
      vi.spyOn(CareerApplication, 'create').mockRejectedValueOnce(new Error('DB write lost'));
      const dbErrRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'DB Fail Candidate')
        .field('email', 'dbfail@example.com')
        .field('phone', '+91 98100 00009')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'dbfail.pdf');

      expect(dbErrRes.status).toBe(500);
      expect(deleteSpy).toHaveBeenCalledTimes(2);
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should return 503 when private storage is disabled or storage upload fails', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );
      const createSpy = vi.spyOn(CareerApplication, 'create');

      // Disabled storage mode (no override)
      resumeStorageService.setProviderOverrideForTest(null);
      const disabledRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Disabled Storage User')
        .field('email', 'disabled@example.com')
        .field('phone', '+91 98100 00010')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(disabledRes.status).toBe(503);
      expect(disabledRes.body.error.code).toBe('RESUME_STORAGE_UNAVAILABLE');
      expect(createSpy).not.toHaveBeenCalled();

      // Storage upload failure
      const failingMem = resumeStorageService.getTestMemoryProvider();
      resumeStorageService.setProviderOverrideForTest(failingMem);
      vi.spyOn(failingMem, 'putObject').mockRejectedValueOnce(
        new AppError('Failed to store resume securely.', 503, 'RESUME_STORAGE_FAILED')
      );

      const uploadFailRes = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Upload Fail User')
        .field('email', 'uploadfail@example.com')
        .field('phone', '+91 98100 00011')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(uploadFailRes.status).toBe(503);
      expect(uploadFailRes.body.error.code).toBe('RESUME_STORAGE_FAILED');
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('should retry cleanly on applicationRef E11000 collision and fail safely if collisions persist', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );

      const mem = resumeStorageService.getTestMemoryProvider();
      const deleteSpy = vi.spyOn(mem, 'deleteObject');
      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication').mockResolvedValue();

      const refCollision = Object.assign(new Error('E11000 duplicate key'), {
        code: 11000,
        keyPattern: { applicationRef: 1 },
      });

      const createSpy = vi
        .spyOn(CareerApplication, 'create')
        .mockRejectedValueOnce(refCollision)
        .mockImplementationOnce(async (doc: any) => ({
          _id: '65f1a2b3c4d5e6f7a8b9c333',
          ...doc,
          createdAt: new Date(),
        }) as any);

      const retryOk = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Retry Success')
        .field('email', 'retryok@example.com')
        .field('phone', '+91 98100 12345')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'retry.pdf');

      expect(retryOk.status).toBe(201);
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(emailSpy).toHaveBeenCalledTimes(1);

      // Exhausted retries should clean up upload and return 503 APPLICATION_REF_COLLISION (not 409 DUPLICATE_APPLICATION)
      createSpy.mockRejectedValue(refCollision);
      const retryExhausted = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Retry Exhausted')
        .field('email', 'retryfail@example.com')
        .field('phone', '+91 98100 12346')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'retry2.pdf');

      expect(retryExhausted.status).toBe(503);
      expect(retryExhausted.body.error.code).toBe('APPLICATION_REF_COLLISION');
      expect(deleteSpy).toHaveBeenCalledTimes(1);
    });

    it('should clean up resume and suppress emails if career closes mid-submission', async () => {
      const findCareerSpy = vi
        .spyOn(Career, 'findOne')
        .mockImplementationOnce(() => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any)
        .mockImplementationOnce(() => ({ lean: vi.fn().mockResolvedValue(null) }) as any);

      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );
      const mem = resumeStorageService.getTestMemoryProvider();
      const deleteSpy = vi.spyOn(mem, 'deleteObject');
      const emailSpy = vi.spyOn(emailService, 'notifyNewCareerApplication');

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Mid Closure Candidate')
        .field('email', 'midclose@example.com')
        .field('phone', '+91 98100 00012')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(findCareerSpy).toHaveBeenCalledTimes(2);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CAREER_CLOSED');
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(emailSpy).not.toHaveBeenCalled();
    });

    it('should reject malformed PDFs (missing %%EOF, HTML polyglot), unexpected multipart fields, and accept PDF 2.0', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );
      vi.spyOn(emailService, 'notifyNewCareerApplication').mockResolvedValue();

      // Missing %%EOF
      const noEof = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'No EOF')
        .field('email', 'noeof@example.com')
        .field('phone', '+91 98100 00013')
        .field('privacyAcknowledged', 'true')
        .attach('resume', Buffer.from('%PDF-1.4\ntruncated content', 'latin1'), 'truncated.pdf');
      expect(noEof.status).toBe(422);
      expect(noEof.body.error.code).toBe('INVALID_FILE_SIGNATURE');

      // HTML prefix polyglot before %PDF-
      const polyglot = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Polyglot Test')
        .field('email', 'poly@example.com')
        .field('phone', '+91 98100 00014')
        .field('privacyAcknowledged', 'true')
        .attach('resume', Buffer.from('<html><script>alert(1)</script>%PDF-1.4\n%%EOF', 'latin1'), 'poly.pdf');
      expect(polyglot.status).toBe(422);
      expect(polyglot.body.error.code).toBe('INVALID_FILE_SIGNATURE');

      // Unexpected multipart file field name
      const wrongField = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Wrong Field')
        .field('email', 'wrongfield@example.com')
        .field('phone', '+91 98100 00015')
        .field('privacyAcknowledged', 'true')
        .attach('attachment', createValidPdfBuffer(), 'cv.pdf');
      expect(wrongField.status).toBe(400);
      expect(wrongField.body.error.code).toBe('INVALID_MULTIPART_REQUEST');

      // Non-multipart JSON submission
      const jsonReq = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .send({ fullName: 'JSON User' });
      expect(jsonReq.status).toBe(400);
      expect(jsonReq.body.error.code).toBe('INVALID_MULTIPART_REQUEST');

      // PDF 2.0 accepted
      vi.spyOn(CareerApplication, 'create').mockImplementationOnce(async (doc: any) => ({
        _id: '65f1a2b3c4d5e6f7a8b9c444',
        ...doc,
        createdAt: new Date(),
      }) as any);
      const pdf2 = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'PDF 2.0 Candidate')
        .field('email', 'pdf2@example.com')
        .field('phone', '+91 98100 00016')
        .field('privacyAcknowledged', 'true')
        .attach('resume', Buffer.from('%PDF-2.0\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'latin1'), 'modern.pdf');
      expect(pdf2.status).toBe(201);
    });

    it('should surface safe error without leaking objectKey if both DB write and storage cleanup fail', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );
      const mem = resumeStorageService.getTestMemoryProvider();
      vi.spyOn(mem, 'deleteObject').mockRejectedValueOnce(new Error('R2 cleanup timeout secret_key_xyz'));
      vi.spyOn(CareerApplication, 'create').mockRejectedValueOnce(new Error('Mongo connection reset'));

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Double Failure')
        .field('email', 'doublefail@example.com')
        .field('phone', '+91 98100 00017')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toContain('resumes/');
      expect(JSON.stringify(res.body)).not.toContain('secret_key_xyz');
    });

    it('should expose applicationsAvailable boolean cleanly on GET /api/careers/:slug', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );

      const availableRes = await request(app).get('/api/careers/senior-crisis-strategist');
      expect(availableRes.status).toBe(200);
      expect(availableRes.body.data.applicationsAvailable).toBe(true);

      resumeStorageService.setProviderOverrideForTest(null);
      const disabledRes = await request(app).get('/api/careers/senior-crisis-strategist');
      expect(disabledRes.status).toBe(200);
      expect(disabledRes.body.data.applicationsAvailable).toBe(false);
    });
  });

  describe('Private R2 Storage Adapter Contract (Deterministic SigV4 & Failure Modes)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('should produce deterministic AWS SigV4 Authorization headers for Cloudflare R2 (region=auto, service=s3)', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-11-27T12:00:00.000Z'));

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 200 }))
        .mockResolvedValueOnce(new Response(createValidPdfBuffer('R2 PDF'), { status: 200 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      global.fetch = fetchMock as any;

      const r2 = new R2S3ResumeStorageProvider({
        accountId: 'testacct123',
        accessKeyId: 'AKIA_TEST_R2',
        secretAccessKey: 'SECRET_TEST_R2_KEY',
        bucketName: 'kalka-private-resumes',
      });

      const buf = createValidPdfBuffer('R2 PDF');
      const stored = await r2.putObject({
        careerId: '65f1a2b3c4d5e6f7a8b9c010',
        file: {
          buffer: buf,
          originalFilename: 'cv.pdf',
          mimeType: 'application/pdf',
          sizeBytes: buf.length,
          sha256: 'abc123',
        },
      });

      expect(stored.provider).toBe('r2');
      expect(stored.objectKey).toMatch(/^resumes\/\d{4}\/\d{2}\/65f1a2b3c4d5e6f7a8b9c010\//);
      expect(fetchMock.mock.calls[0][0]).toContain(
        'https://testacct123.r2.cloudflarestorage.com/kalka-private-resumes/resumes/'
      );

      const putHeaders = fetchMock.mock.calls[0][1].headers;
      expect(putHeaders['x-amz-date']).toBe('20261127T120000Z');
      expect(putHeaders['x-amz-content-sha256']).toMatch(/^[a-f0-9]{64}$/);
      expect(putHeaders.Authorization).toContain(
        'Credential=AKIA_TEST_R2/20261127/auto/s3/aws4_request'
      );
      expect(putHeaders.Authorization).toContain(
        'SignedHeaders=content-disposition;content-type;host;x-amz-content-sha256;x-amz-date'
      );

      const downloaded = await r2.getObject(stored.objectKey);
      expect(downloaded.sizeBytes).toBe(buf.length);
      expect(downloaded.contentType).toBe('application/pdf');
      expect(fetchMock.mock.calls[1][1].headers.Authorization).toContain(
        'SignedHeaders=host;x-amz-content-sha256;x-amz-date'
      );

      await r2.deleteObject(stored.objectKey);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');
    });

    it('should handle R2 404, oversized downloads, provider 5xx, timeouts, filename truncation, and env restrictions', async () => {
      const r2 = new R2S3ResumeStorageProvider({
        accountId: 'testacct123',
        accessKeyId: 'AKIA_TEST_R2',
        secretAccessKey: 'SECRET_TEST_R2_KEY',
        bucketName: 'kalka-private-resumes',
      });

      // 404 on GetObject
      global.fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 })) as any;
      await expect(r2.getObject('resumes/missing.pdf')).rejects.toMatchObject({ statusCode: 404 });

      // Oversized Content-Length on GetObject
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(null, {
          status: 200,
          headers: { 'content-length': String(MAX_RESUME_DOWNLOAD_BYTES + 1) },
        })
      ) as any;
      await expect(r2.getObject('resumes/huge.pdf')).rejects.toMatchObject({ statusCode: 502 });

      // Malformed Content-Length header on GetObject
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response('small-body', {
          status: 200,
          headers: { 'content-length': 'not-a-number' },
        })
      ) as any;
      await expect(r2.getObject('resumes/bad-length.pdf')).rejects.toMatchObject({ statusCode: 502 });

      // Streamed chunked response exceeding MAX_RESUME_DOWNLOAD_BYTES without Content-Length cancels early
      let chunksPulled = 0;
      let streamCancelled = false;
      const chunkSize = 2 * 1024 * 1024; // 2 MB chunks -> 6 pulls exceeds 10 MB bound
      const oversizedStream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksPulled += 1;
          if (chunksPulled > 12) {
            controller.close();
            return;
          }
          controller.enqueue(new Uint8Array(chunkSize));
        },
        cancel() {
          streamCancelled = true;
        },
      });
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(oversizedStream, { status: 200 })
      ) as any;
      await expect(r2.getObject('resumes/chunked-overflow.pdf')).rejects.toMatchObject({
        statusCode: 502,
        errorCode: 'RESUME_STORAGE_FAILED',
      });
      expect(streamCancelled).toBe(true);
      expect(chunksPulled).toBeLessThanOrEqual(7);

      // Exact MAX_RESUME_DOWNLOAD_BYTES payload accepted; MAX_RESUME_DOWNLOAD_BYTES + 1 rejected; null body fails closed
      const exactLimitStream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(new Uint8Array(MAX_RESUME_DOWNLOAD_BYTES));
          ctrl.close();
        },
      });
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(exactLimitStream, { status: 200 })
      ) as any;
      const exactResult = await r2.getObject('resumes/exact-limit.pdf');
      expect(exactResult.sizeBytes).toBe(MAX_RESUME_DOWNLOAD_BYTES);

      const plusOneStream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(new Uint8Array(MAX_RESUME_DOWNLOAD_BYTES + 1));
          ctrl.close();
        },
      });
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(plusOneStream, { status: 200 })
      ) as any;
      await expect(r2.getObject('resumes/limit-plus-one.pdf')).rejects.toMatchObject({
        statusCode: 502,
        errorCode: 'RESUME_STORAGE_FAILED',
      });

      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(null, { status: 200 })
      ) as any;
      await expect(r2.getObject('resumes/empty-null.pdf')).rejects.toMatchObject({
        statusCode: 502,
        errorCode: 'RESUME_STORAGE_FAILED',
      });

      // Stalled reader.read() aborts promptly via signal without hanging indefinitely
      let stalledCancelled = false;
      const stalledStream = new ReadableStream<Uint8Array>({
        pull() {
          return new Promise<void>(() => {
            // intentionally never resolves upstream chunk
          });
        },
        cancel() {
          stalledCancelled = true;
        },
      });
      global.fetch = vi.fn().mockResolvedValueOnce(
        new Response(stalledStream, { status: 200 })
      ) as any;
      const disconnectAbort = new AbortController();
      setTimeout(() => disconnectAbort.abort(), 30);
      await expect(
        r2.getObject('resumes/stalled.pdf', { signal: disconnectAbort.signal })
      ).rejects.toMatchObject({
        statusCode: 503,
        errorCode: 'RESUME_STORAGE_UNAVAILABLE',
      });
      expect(stalledCancelled).toBe(true);

      // Bounded resume download concurrency caps at 4 and returns 429 RESUME_DOWNLOAD_BUSY on 5th concurrent request
      const { agent: hrAgent } = await createAuthenticatedSession({ role: 'HR_MANAGER' });
      const appId = '65f1a2b3c4d5e6f7a8b9c099';
      vi.spyOn(CareerApplication, 'findById').mockImplementation(() => ({
        select: () => ({
          lean: vi.fn().mockResolvedValue({
            _id: appId,
            applicationRef: 'APP-20261129-CONC01',
            resume: { provider: 'memory-test', objectKey: 'resumes/conc.pdf', originalFilename: 'cv.pdf' },
          }),
        }),
      }) as any);

      let releasePending!: () => void;
      const blocker = new Promise<void>((resolve) => {
        releasePending = resolve;
      });
      resumeStorageService.setProviderOverrideForTest({
        name: 'memory-test',
        isAvailable: () => true,
        putObject: vi.fn(),
        deleteObject: vi.fn(),
        getObject: vi.fn().mockImplementation(async () => {
          await blocker;
          return { buffer: createValidPdfBuffer('Concurrent'), contentType: 'application/pdf', sizeBytes: 42 };
        }),
      } as any);

      const inFlight = Array.from({ length: 4 }, () =>
        hrAgent.get(`/api/admin/career-applications/${appId}/resume`).then((r) => r)
      );
      await new Promise((r) => setTimeout(r, 40));
      const fifth = await hrAgent.get(`/api/admin/career-applications/${appId}/resume`);
      expect(fifth.status).toBe(429);
      expect(fifth.body.error.code).toBe('RESUME_DOWNLOAD_BUSY');

      releasePending();
      const finished = await Promise.all(inFlight);
      expect(finished.every((r) => r.status === 200)).toBe(true);
      resumeStorageService.setProviderOverrideForTest(null);

      // Transport timeout on DeleteObject wraps safely as AppError 503
      const abortErr = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      global.fetch = vi.fn().mockRejectedValueOnce(abortErr) as any;
      await expect(r2.deleteObject('resumes/timeout.pdf')).rejects.toMatchObject({
        statusCode: 503,
        errorCode: 'RESUME_STORAGE_UNAVAILABLE',
      });

      // Long filename truncation preserves .pdf suffix
      const sanitizedLong = sanitizePdfFilename(`${'a'.repeat(130)}.pdf`);
      expect(sanitizedLong.length).toBeLessThanOrEqual(120);
      expect(sanitizedLong.endsWith('.pdf')).toBe(true);

      // Env restricts memory-test in production & malformed R2_ACCOUNT_ID
      const prodMemoryEnv = envSchema.safeParse({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost/test',
        GOOGLE_CLIENT_ID: 'cid',
        GOOGLE_CLIENT_SECRET: 'csec',
        SESSION_SECRET: 'a_very_long_test_session_secret_value_min_32_chars',
        RESUME_STORAGE_PROVIDER: 'memory-test',
      });
      expect(prodMemoryEnv.success).toBe(false);

      const badR2Env = envSchema.safeParse({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost/test',
        GOOGLE_CLIENT_ID: 'cid',
        GOOGLE_CLIENT_SECRET: 'csec',
        SESSION_SECRET: 'a_very_long_test_session_secret_value_min_32_chars',
        RESUME_STORAGE_PROVIDER: 'r2',
        R2_ACCOUNT_ID: 'https://evil.example.com',
        R2_ACCESS_KEY_ID: 'key',
        R2_SECRET_ACCESS_KEY: 'secret',
        R2_BUCKET_NAME: 'Invalid_Bucket',
      });
      expect(badR2Env.success).toBe(false);
    });
  });

  describe('Admin Recruitment RBAC, Resume Download, Status Policy & Deletion', () => {
    const appId = '65f1a2b3c4d5e6f7a8b9d100';

    it('should reject unauthenticated access with 401 and enforce strict RBAC separation', async () => {
      const unauth = await request(app).get('/api/admin/career-applications');
      expect(unauth.status).toBe(401);

      // CONTENT_MANAGER has careers:view ONLY — must NOT access candidate applications or resumes
      const { agent: contentAgent } = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });
      const cmList = await contentAgent.get('/api/admin/career-applications');
      const cmResume = await contentAgent.get(`/api/admin/career-applications/${appId}/resume`);
      expect(cmList.status).toBe(403);
      expect(cmResume.status).toBe(403);

      // EDITOR & LEAD_MANAGER & inactive users must also be blocked
      const { agent: editorAgent } = await createAuthenticatedSession({ role: 'EDITOR' });
      const { agent: leadAgent } = await createAuthenticatedSession({ role: 'LEAD_MANAGER' });
      expect((await editorAgent.get('/api/admin/career-applications')).status).toBe(403);
      expect((await leadAgent.get('/api/admin/career-applications')).status).toBe(403);
      expect((await leadAgent.get(`/api/admin/career-applications/${appId}/resume`)).status).toBe(403);

      const inactiveSession = await createAuthenticatedSession({ role: 'HR_MANAGER' });
      inactiveSession.setActive(false);
      expect((await inactiveSession.agent.get('/api/admin/career-applications')).status).toBe(403);
    });

    it('should allow HR_MANAGER to list, view, update valid statuses, add notes, archive, and download resumes, but deny deletion', async () => {
      const { agent: hrAgent } = await createAuthenticatedSession({ role: 'HR_MANAGER' });

      // Store real PDF in test memory store
      const mem = resumeStorageService.getTestMemoryProvider();
      const storedObj = await mem.putObject({
        careerId: publishedCareer._id,
        file: {
          buffer: createValidPdfBuffer('Confidential Candidate'),
          originalFilename: 'Ananya_Resume.pdf',
          mimeType: 'application/pdf',
          sizeBytes: createValidPdfBuffer('Confidential Candidate').length,
          sha256: 'deadbeef',
        },
      });

      vi.spyOn(CareerApplication, 'find').mockReturnValue({
        select: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            skip: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                lean: vi.fn().mockResolvedValue([
                  {
                    _id: appId,
                    applicationRef: 'APP-20261127-AAA111',
                    careerId: publishedCareer._id,
                    jobTitleSnapshot: 'Senior Crisis Strategist',
                    jobSlugSnapshot: 'senior-crisis-strategist',
                    fullName: 'Ananya Rao',
                    email: 'ananya@example.com',
                    status: 'RECEIVED',
                    archived: false,
                    createdAt: new Date(),
                  },
                ]),
              }),
            }),
          }),
        }),
      } as any);
      vi.spyOn(CareerApplication, 'countDocuments').mockResolvedValue(1);

      const listRes = await hrAgent.get('/api/admin/career-applications');
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(JSON.stringify(listRes.body)).not.toContain(storedObj.objectKey);

      // Detail masks private storage objectKey
      vi.spyOn(CareerApplication, 'findById').mockImplementation(((idArg: string) => {
        if (idArg !== appId) {
          return {
            populate: vi.fn().mockReturnValue({
              populate: vi.fn().mockReturnValue({
                populate: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(null) }),
              }),
            }),
            select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(null) }),
            lean: vi.fn().mockResolvedValue(null),
          } as any;
        }
        return {
          populate: vi.fn().mockReturnValue({
            populate: vi.fn().mockReturnValue({
              populate: vi.fn().mockReturnValue({
                lean: vi.fn().mockResolvedValue({
                  _id: appId,
                  applicationRef: 'APP-20261127-AAA111',
                  fullName: 'Ananya Rao',
                  status: 'RECEIVED',
                  resume: storedObj,
                  notes: [],
                  statusHistory: [],
                }),
              }),
            }),
          }),
          select: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue({
              _id: appId,
              applicationRef: 'APP-20261127-AAA111',
              resume: storedObj,
            }),
          }),
          lean: vi.fn().mockResolvedValue({
            _id: appId,
            status: 'RECEIVED',
            resume: storedObj,
          }),
        } as any;
      }) as any);

      const detailRes = await hrAgent.get(`/api/admin/career-applications/${appId}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.resume.originalFilename).toBe('Ananya_Resume.pdf');
      expect(detailRes.body.data.resume.objectKey).toBeUndefined();

      // Resume download streams PDF cleanly with attachment headers
      const dlRes = await hrAgent
        .get(`/api/admin/career-applications/${appId}/resume`)
        .buffer(true);
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers['content-type']).toContain('application/pdf');
      expect(dlRes.headers['content-disposition']).toContain('attachment;');
      expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
      expect(dlRes.headers['cache-control']).toBe('private, no-store');

      // Invalid ID returns 400; missing ID returns 404
      expect((await hrAgent.get('/api/admin/career-applications/bad-id')).status).toBe(400);
      expect(
        (await hrAgent.get('/api/admin/career-applications/65f1a2b3c4d5e6f7a8b9d999')).status
      ).toBe(404);

      // Invalid skipped status transition RECEIVED -> SELECTED must fail with 422
      const badTransition = await hrAgent
        .patch(`/api/admin/career-applications/${appId}/status`)
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'SELECTED' });
      expect(badTransition.status).toBe(422);
      expect(badTransition.body.error.code).toBe('INVALID_STATUS_TRANSITION');

      // CSRF protection must block missing Origin on mutations
      const noOrigin = await hrAgent
        .patch(`/api/admin/career-applications/${appId}/status`)
        .send({ status: 'UNDER_REVIEW' });
      expect(noOrigin.status).toBe(403);

      // Valid transition RECEIVED -> UNDER_REVIEW
      vi.spyOn(CareerApplication, 'findOneAndUpdate').mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue({
              _id: appId,
              status: 'UNDER_REVIEW',
              statusHistory: [{ fromStatus: 'RECEIVED', toStatus: 'UNDER_REVIEW' }],
              resume: storedObj,
            }),
          }),
        }),
      } as any);

      const goodTransition = await hrAgent
        .patch(`/api/admin/career-applications/${appId}/status`)
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'UNDER_REVIEW', expectedCurrentStatus: 'RECEIVED', reason: 'Screening started' });
      expect(goodTransition.status).toBe(200);
      expect(goodTransition.body.data.status).toBe('UNDER_REVIEW');

      // Concurrent stale expectedCurrentStatus must return 409 CONCURRENT_MODIFICATION
      const staleTransition = await hrAgent
        .patch(`/api/admin/career-applications/${appId}/status`)
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'UNDER_REVIEW', expectedCurrentStatus: 'SHORTLISTED' });
      expect(staleTransition.status).toBe(409);
      expect(staleTransition.body.error.code).toBe('CONCURRENT_MODIFICATION');

      // Add internal note & archive
      vi.spyOn(CareerApplication, 'findByIdAndUpdate').mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue({ _id: appId, notes: [{ content: 'Strong fit' }] }),
          }),
          lean: vi.fn().mockResolvedValue({ _id: appId, archived: true }),
        }),
      } as any);

      const noteRes = await hrAgent
        .post(`/api/admin/career-applications/${appId}/notes`)
        .set('Origin', 'http://localhost:3000')
        .send({ content: 'Strong fit for crisis desk.' });
      expect(noteRes.status).toBe(200);

      const archiveRes = await hrAgent
        .patch(`/api/admin/career-applications/${appId}/archive`)
        .set('Origin', 'http://localhost:3000')
        .send({ archived: true });
      expect(archiveRes.status).toBe(200);

      // HR_MANAGER must NOT permanently delete
      const hrDelete = await hrAgent
        .delete(`/api/admin/career-applications/${appId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ confirmPermanentDelete: true });
      expect(hrDelete.status).toBe(403);
    });

    it('should require deliberate reopen confirmation and allow SUPER_ADMIN permanent deletion with storage cleanup', async () => {
      const { agent: superAgent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const mem = resumeStorageService.getTestMemoryProvider();
      const storedObj = await mem.putObject({
        careerId: publishedCareer._id,
        file: {
          buffer: createValidPdfBuffer('Delete Test'),
          originalFilename: 'delete.pdf',
          mimeType: 'application/pdf',
          sizeBytes: createValidPdfBuffer('Delete Test').length,
          sha256: 'cafebabe',
        },
      });

      vi.spyOn(CareerApplication, 'findById').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue({ _id: appId, status: 'REJECTED' }) }) as any
      );

      // Reopen without confirmReopen fails
      const unconfirmedReopen = await superAgent
        .patch(`/api/admin/career-applications/${appId}/status`)
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'UNDER_REVIEW', confirmReopen: false });
      expect(unconfirmedReopen.status).toBe(422);

      // Reopen WITH confirmReopen: true succeeds
      vi.spyOn(CareerApplication, 'findOneAndUpdate').mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            lean: vi.fn().mockResolvedValue({ _id: appId, status: 'UNDER_REVIEW' }),
          }),
        }),
      } as any);
      const confirmedReopen = await superAgent
        .patch(`/api/admin/career-applications/${appId}/status`)
        .set('Origin', 'http://localhost:3000')
        .send({ status: 'UNDER_REVIEW', confirmReopen: true, reason: 'Executive override' });
      expect(confirmedReopen.status).toBe(200);

      // Permanent delete requires explicit confirmation
      const unconfirmedDelete = await superAgent
        .delete(`/api/admin/career-applications/${appId}`)
        .set('Origin', 'http://localhost:3000')
        .send({});
      expect(unconfirmedDelete.status).toBe(422);

      vi.spyOn(CareerApplication, 'findByIdAndDelete').mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: appId,
          applicationRef: 'APP-20261127-DEL001',
          resume: storedObj,
        }),
      } as any);

      const confirmedDelete = await superAgent
        .delete(`/api/admin/career-applications/${appId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ confirmPermanentDelete: true });
      expect(confirmedDelete.status).toBe(200);
      expect(confirmedDelete.body.data.deleted).toBe(true);
      expect(confirmedDelete.body.data.storageDeleted).toBe(true);
      expect(mem.hasObject(storedObj.objectKey)).toBe(false);

      // Reporting storageDeleted=false when storage is disabled/unavailable instead of false-positive true
      resumeStorageService.setProviderOverrideForTest(null);
      const disabledDelete = await superAgent
        .delete(`/api/admin/career-applications/${appId}`)
        .set('Origin', 'http://localhost:3000')
        .send({ confirmPermanentDelete: true });
      expect(disabledDelete.status).toBe(200);
      expect(disabledDelete.body.data.storageDeleted).toBe(false);

      // Invalid calendar date filter returns 422
      const badDateRes = await superAgent.get('/api/admin/career-applications?fromDate=2026-99-99');
      expect(badDateRes.status).toBe(422);

      // Application detail remains accessible with jobTitleSnapshot if referenced Career doc was deleted
      vi.spyOn(CareerApplication, 'findById').mockReturnValueOnce({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockReturnValue({
            populate: vi.fn().mockReturnValue({
              lean: vi.fn().mockResolvedValue({
                _id: appId,
                applicationRef: 'APP-20261127-ORPHAN',
                careerId: null,
                jobTitleSnapshot: 'Former Principal Advisor Role',
                jobSlugSnapshot: 'former-principal-advisor',
                fullName: 'Orphan Snapshot Candidate',
                status: 'RECEIVED',
                notes: [],
                statusHistory: [],
              }),
            }),
          }),
        }),
      } as any);
      const orphanRes = await superAgent.get(`/api/admin/career-applications/${appId}`);
      expect(orphanRes.status).toBe(200);
      expect(orphanRes.body.data.jobTitleSnapshot).toBe('Former Principal Advisor Role');
    });
  });

  describe('Phase 2D Career Email Integration & Resilience', () => {
    it('should dispatch independent HR and candidate emails without resume URLs or deadline guarantees', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'HR email failed' }), { status: 500 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: 're_cand_ok' }), { status: 201 }));
      global.fetch = fetchMock as any;

      const service = new EmailService(createEmailConfig());
      const report = await service.dispatchCareerApplicationNotifications({
        applicationReferenceId: 'APP-20261127-XYZ123',
        roleTitle: 'Senior Crisis Strategist',
        department: 'Crisis Advisory',
        fullName: 'Meera Kapoor',
        email: 'meera@example.com',
        adminPortalUrl: 'https://kalka-ten.vercel.app/admin/careers/applications/123',
        submittedAt: new Date('2026-11-27T01:00:00.000Z'),
      });

      expect(report.hrNotification.accepted).toBe(false);
      expect(report.candidateAcknowledgement.accepted).toBe(true);
      expect(report.candidateAcknowledgement.messageId).toBe('re_cand_ok');

      expect(fetchMock.mock.calls[0][1].headers['Idempotency-Key']).toBe('career-hr-APP-20261127-XYZ123');
      expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe(
        'career-candidate-APP-20261127-XYZ123'
      );

      const hrBody = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(hrBody.html).not.toContain('resumes/');
      expect(hrBody.html).toContain('/admin/careers/applications/123');

      const candBody = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(candBody.html).not.toContain('interview');
      expect(candBody.html).not.toContain('business days');
      expect(candBody.text).toContain('APP-20261127-XYZ123');
    });

    it('should persist application with 201 even if background email notification fails', async () => {
      vi.spyOn(Career, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(publishedCareer) }) as any
      );
      vi.spyOn(CareerApplication, 'findOne').mockImplementation(
        () => ({ lean: vi.fn().mockResolvedValue(null) }) as any
      );
      vi.spyOn(CareerApplication, 'create').mockImplementation(async (doc: any) => ({
        _id: '65f1a2b3c4d5e6f7a8b9c111',
        ...doc,
        createdAt: new Date(),
      }) as any);
      vi.spyOn(emailService, 'notifyNewCareerApplication').mockRejectedValue(
        new Error('Resend network outage re_secret_should_never_leak')
      );

      const res = await request(app)
        .post('/api/careers/senior-crisis-strategist/apply')
        .field('fullName', 'Resilient Candidate')
        .field('email', 'resilient@example.com')
        .field('phone', '+91 98100 00099')
        .field('privacyAcknowledged', 'true')
        .attach('resume', createValidPdfBuffer(), 'cv.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain('re_secret_should_never_leak');
    });
  });
});
