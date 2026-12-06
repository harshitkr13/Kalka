/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { Service } from '../src/models/Service';
import { Industry } from '../src/models/Industry';
import { Client } from '../src/models/Client';
import { Office } from '../src/models/Office';
import { Settings } from '../src/models/Settings';
import { Blog } from '../src/models/Blog';
import { Career } from '../src/models/Career';
import { Award } from '../src/models/Award';
import { Lead } from '../src/models/Lead';
import {
  buildAllowedOriginSet,
  normalizeStrictOrigin,
  parseConfiguredOrigins,
} from '../src/utils/origins';
import { escapeRegex } from '../src/utils/querySafety';
import { sanitizeUrl } from '../src/middleware/requestLogger';
import { sanitizeForLog } from '../src/utils/logger';
import { csrfOriginProtection } from '../src/middleware/csrf';
import {
  assertSafeSeedEnvironment,
  inspectMigrationPlan,
  isRemoteDatabaseUri,
  seedClients,
  seedDatabase,
  seedIndustries,
} from '../src/utils/seeder';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';
import { emailService } from '../src/services/email/email.service';

const ORIGINAL_MONGODB_URI = process.env.MONGODB_URI;

describe('Phase 2B Security & Validation Hardening', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = ORIGINAL_MONGODB_URI;
    delete process.env.ALLOW_PRODUCTION_SEED;
  });

  describe('Task 2B.1 — Strict CORS Allowlist & Preflight', () => {
    it('should permit https://kalka-ten.vercel.app and http://localhost:3000 with credentials', async () => {
      const prodRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://kalka-ten.vercel.app');
      expect(prodRes.status).toBe(200);
      expect(prodRes.headers['access-control-allow-origin']).toBe('https://kalka-ten.vercel.app');
      expect(prodRes.headers['access-control-allow-credentials']).toBe('true');

      const preflightRes = await request(app)
        .options('/api/health')
        .set('Origin', 'http://localhost:3000')
        .set('Access-Control-Request-Method', 'GET');
      expect([200, 204]).toContain(preflightRes.status);
      expect(preflightRes.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(preflightRes.headers['access-control-allow-credentials']).toBe('true');
    });

    it('should reject arbitrary third-party Vercel origins, null origins, and malformed Origin headers with 403', async () => {
      for (const badOrigin of [
        'https://evil-attacker.vercel.app',
        'https://kalka-ten.vercel.app.attacker.com',
        'null',
        'not-a-valid-url',
      ]) {
        const res = await request(app).get('/api/health').set('Origin', badOrigin);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');
        expect(res.headers['access-control-allow-origin']).toBeUndefined();

        const preflight = await request(app)
          .options('/api/health')
          .set('Origin', badOrigin)
          .set('Access-Control-Request-Method', 'POST');
        expect(preflight.status).toBe(403);
        expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      }
    });

    it('should permit missing Origin header without reflecting Access-Control-Allow-Origin', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should validate configured origins and support Netlify/custom domains via config while rejecting wildcards', () => {
      expect(() => parseConfiguredOrigins('*')).toThrow(/wildcards/i);
      expect(() => parseConfiguredOrigins('https://*.vercel.app')).toThrow(/wildcards/i);
      expect(() => normalizeStrictOrigin('ftp://example.com')).toThrow(/protocol/i);
      expect(() => normalizeStrictOrigin('https://kalka.co/admin')).toThrow(/path/i);

      const origins = buildAllowedOriginSet({
        corsOrigins: parseConfiguredOrigins('https://kalka.co, https://kalka-media.netlify.app'),
        previewOrigins: parseConfiguredOrigins('https://deploy-preview-42--kalka.netlify.app'),
        frontendUrl: normalizeStrictOrigin('https://kalka.co'),
      });
      expect(origins.has('https://kalka.co')).toBe(true);
      expect(origins.has('https://kalka-media.netlify.app')).toBe(true);
      expect(origins.has('https://deploy-preview-42--kalka.netlify.app')).toBe(true);
      // Not unconditionally hardcoded when custom production origins are explicitly configured
      expect(origins.has('https://kalka-ten.vercel.app')).toBe(false);

      // Production mode strips localhost automatically and uses default only when no non-local origin exists
      const prodOriginsWithLocal = buildAllowedOriginSet({
        corsOrigins: parseConfiguredOrigins('http://localhost:3000, https://kalka.co'),
        frontendUrl: normalizeStrictOrigin('http://localhost:3000'),
        nodeEnv: 'production',
      });
      expect(prodOriginsWithLocal.has('http://localhost:3000')).toBe(false);
      expect(prodOriginsWithLocal.has('https://kalka.co')).toBe(true);

      const prodFallbackOnly = buildAllowedOriginSet({
        corsOrigins: ['http://localhost:3000'],
        frontendUrl: 'http://127.0.0.1:3000',
        nodeEnv: 'production',
      });
      expect(prodFallbackOnly.has('http://localhost:3000')).toBe(false);
      expect(prodFallbackOnly.has('https://kalka-ten.vercel.app')).toBe(true);
    });
  });

  describe('Task 2B.2 — Search & Regex Injection Protection', () => {
    it('escapeRegex should escape all RegExp metacharacters', () => {
      const dangerous = 'a.*+?^${}()|[]\\b';
      const escaped = escapeRegex(dangerous);
      expect(() => new RegExp(escaped, 'i')).not.toThrow();
      expect(new RegExp(escaped, 'i').test(dangerous)).toBe(true);
      expect(new RegExp(escaped, 'i').test('aXXXb')).toBe(false);
    });

    it('should handle malformed regex search strings safely across admin and public endpoints without 500', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const serviceFindSpy = vi.spyOn(Service, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      } as any);
      vi.spyOn(Service, 'countDocuments').mockResolvedValue(0);

      const adminSearch = await agent.get('/api/admin/services').query({
        search: '[unclosed(group.*\\+?',
      });
      expect(adminSearch.status).toBe(200);
      expect(serviceFindSpy).toHaveBeenCalled();

      vi.spyOn(Blog, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      } as any);
      vi.spyOn(Blog, 'countDocuments').mockResolvedValue(0);

      const publicSearch = await request(app)
        .get('/api/blogs')
        .query({ category: 'Corporate(PR)[2026]*', tag: '$100+^' });
      expect(publicSearch.status).toBe(200);
    });

    it('should reject oversized search strings (>100 chars) and MongoDB operator objects with 422', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const longRes = await agent
        .get('/api/admin/services')
        .query({ search: 'a'.repeat(101) });
      expect(longRes.status).toBe(422);
      expect(longRes.body.error.code).toBe('VALIDATION_ERROR');

      const operatorRes = await agent
        .get('/api/admin/services')
        .query({ 'search[$ne]': 'public-relations' });
      expect(operatorRes.status).toBe(422);
      expect(operatorRes.body.error.code).toBe('VALIDATION_ERROR');

      const publicOperatorRes = await request(app)
        .get('/api/blogs')
        .query({ 'category[$regex]': '.*' });
      expect(publicOperatorRes.status).toBe(422);
      expect(publicOperatorRes.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Task 2B.3 — Sorting & Pagination Validation', () => {
    it('should reject unsupported sort fields with 422 while allowing whitelisted fields', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const badSort = await agent
        .get('/api/admin/leads')
        .query({ sort: '$where' });
      expect(badSort.status).toBe(422);
      expect(badSort.body.error.code).toBe('VALIDATION_ERROR');

      const sortSpy = vi.fn().mockReturnThis();
      vi.spyOn(Lead, 'find').mockReturnValue({
        populate: vi.fn().mockReturnThis(),
        sort: sortSpy,
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      } as any);
      vi.spyOn(Lead, 'countDocuments').mockResolvedValue(0);

      const goodSort = await agent
        .get('/api/admin/leads')
        .query({ sort: 'priority', order: 'asc', page: '2', limit: '10' });
      expect(goodSort.status).toBe(200);
      expect(sortSpy).toHaveBeenCalledWith({ priority: 1 });
    });

    it('should reject NaN, Infinity, negative, zero, float, and oversized pagination inputs with 422', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      for (const badParams of [
        { page: 'abc' },
        { page: '0' },
        { page: '-2' },
        { page: '1.5' },
        { page: 'Infinity' },
        { limit: '0' },
        { limit: '101' },
        { limit: 'NaN' },
      ]) {
        const adminRes = await agent.get('/api/admin/services').query(badParams);
        expect(adminRes.status).toBe(422);
        expect(adminRes.body.error.code).toBe('VALIDATION_ERROR');

        const publicRes = await request(app).get('/api/blogs').query(badParams);
        expect(publicRes.status).toBe(422);
        expect(publicRes.body.error.code).toBe('VALIDATION_ERROR');
      }

      const awardYearBad = await request(app).get('/api/awards').query({ year: 'notayear' });
      expect(awardYearBad.status).toBe(422);

      vi.spyOn(Award, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      } as any);
      vi.spyOn(Award, 'countDocuments').mockResolvedValue(0);
      const awardYearGood = await request(app).get('/api/awards').query({ year: '2025' });
      expect(awardYearGood.status).toBe(200);
    });
  });

  describe('Task 2B.4 & 2B.5 — CSRF, Inactive Users & Careers RBAC', () => {
    it('should block authenticated admin mutations with missing, untrusted, or spoofed-host Origin headers', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });
      const createSpy = vi.spyOn(Service, 'create');

      const missingOrigin = await agent.post('/api/admin/services').send({ name: 'X' });
      expect(missingOrigin.status).toBe(403);
      expect(missingOrigin.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');

      const spoofedHost = await agent
        .post('/api/admin/services')
        .set('X-Forwarded-Host', 'kalka-ten.vercel.app')
        .set('Host', 'kalka-ten.vercel.app')
        .send({ name: 'X' });
      expect(spoofedHost.status).toBe(403);
      expect(spoofedHost.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');

      const badOrigin = await agent
        .post('/api/admin/services')
        .set('Origin', 'https://evil-site.vercel.app')
        .send({ name: 'X' });
      expect(badOrigin.status).toBe(403);
      expect(badOrigin.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');

      const badReferer = await agent
        .post('/api/admin/services')
        .set('Referer', 'https://evil-site.vercel.app/csrf')
        .send({ name: 'X' });
      expect(badReferer.status).toBe(403);
      expect(badReferer.body.error.code).toBe('CSRF_ORIGIN_INVALID');

      const crossSiteHeader = await agent
        .post('/api/admin/services')
        .set('Sec-Fetch-Site', 'cross-site')
        .send({ name: 'X' });
      expect(crossSiteHeader.status).toBe(403);
      expect(crossSiteHeader.body.error.code).toBe('CSRF_ORIGIN_INVALID');
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('csrfOriginProtection directly rejects untrusted Origin without relying on CORS middleware', () => {
      const next = vi.fn();
      const mockReq = {
        method: 'POST',
        get: (header: string) =>
          header.toLowerCase() === 'origin' ? 'https://evil-attacker.vercel.app' : undefined,
      } as any;

      csrfOriginProtection(mockReq, {} as any, next);
      expect(next).toHaveBeenCalledTimes(1);
      const err = next.mock.calls[0][0];
      expect(err?.statusCode).toBe(403);
      expect(err?.errorCode).toBe('CSRF_ORIGIN_INVALID');
    });

    it('should deny inactive users with 403 ACCOUNT_DISABLED across protected routes', async () => {
      const session = await createAuthenticatedSession({ role: 'SUPER_ADMIN', active: true });
      session.setActive(false);

      const meRes = await session.agent.get('/api/auth/me');
      expect(meRes.status).toBe(403);
      expect(meRes.body.error.code).toBe('ACCOUNT_DISABLED');
    });

    it('CONTENT_MANAGER can view closed careers (200) but is blocked (403) from create, edit, and delete', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'CONTENT_MANAGER' });

      const findSpy = vi.spyOn(Career, 'find').mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      } as any);
      vi.spyOn(Career, 'countDocuments').mockResolvedValue(0);

      const listRes = await agent.get('/api/admin/careers').query({ status: 'closed' });
      expect(listRes.status).toBe(200);
      expect(findSpy).toHaveBeenCalledWith({ status: 'closed' });

      const createRes = await agent
        .post('/api/admin/careers')
        .set('Origin', 'https://kalka-ten.vercel.app')
        .send({ title: 'PR Fellow' });
      expect(createRes.status).toBe(403);

      const patchRes = await agent
        .patch('/api/admin/careers/507f1f77bcf86cd799439055')
        .set('Origin', 'https://kalka-ten.vercel.app')
        .send({ status: 'closed' });
      expect(patchRes.status).toBe(403);

      const deleteRes = await agent
        .delete('/api/admin/careers/507f1f77bcf86cd799439055')
        .set('Origin', 'https://kalka-ten.vercel.app');
      expect(deleteRes.status).toBe(403);
    });
  });

  describe('Task 2B.6 — Sensitive Query Log Redaction', () => {
    it('should redact case-varied, repeated, double-encoded params, secrets, and URL fragments', () => {
      const rawUrl =
        '/api/auth/google/callback?Code=secret1&code=secret2&%2563%256f%2564%2565=dbl&%73%74%61%74%65=st1&NONCE=n1&api_key=k1&Sid=s1&safe=ok#access_token=frag';
      const sanitized = sanitizeUrl(rawUrl);

      expect(sanitized).not.toContain('secret1');
      expect(sanitized).not.toContain('secret2');
      expect(sanitized).not.toContain('dbl');
      expect(sanitized).not.toContain('st1');
      expect(sanitized).not.toContain('n1');
      expect(sanitized).not.toContain('k1');
      expect(sanitized).not.toContain('s1');
      expect(sanitized).not.toContain('frag');
      expect(sanitized).toContain('safe=ok');
      expect(sanitized).toContain('%5BREDACTED%5D');
    });

    it('sanitizeForLog should redact nested objects, Error objects, and circular structures without mutating originals', () => {
      const original = {
        nested: {
          authorization: 'Bearer secret_jwt_token',
          cookie: 'kalka.sid=secret123',
          uri: 'mongodb+srv://admin:supersecret@cluster0.mongodb.net/prod',
          safeField: 'preserved',
        },
        err: new Error('Failed connecting to mongodb+srv://user:p4ssw0rd@cluster0.mongodb.net/db'),
      } as any;
      original.self = original;

      const sanitized = sanitizeForLog(original) as any;

      expect(sanitized.nested.authorization).toBe('*****');
      expect(sanitized.nested.cookie).toBe('*****');
      expect(sanitized.nested.uri).toContain('*****');
      expect(sanitized.nested.uri).not.toContain('supersecret');
      expect(sanitized.nested.safeField).toBe('preserved');
      expect(sanitized.err.message).not.toContain('p4ssw0rd');
      expect(sanitized.self).toBe('[CIRCULAR]');

      // Original payload remains unmutated
      expect(original.nested.authorization).toBe('Bearer secret_jwt_token');
      expect(original.nested.cookie).toBe('kalka.sid=secret123');
      expect(original.err.message).toContain('p4ssw0rd');
    });
  });

  describe('Task 2B.7 — Seeder Safety & Targeted Industry Isolation', () => {
    it('should block seed execution in production OR remote Atlas URIs even when NODE_ENV=development and ignore persistent env overrides', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ALLOW_PRODUCTION_SEED = 'true';
      expect(() => assertSafeSeedEnvironment()).toThrow(/Production\/remote seeding blocked/i);
      await expect(seedIndustries()).rejects.toThrow(/Production\/remote seeding blocked/i);
      await expect(seedDatabase()).rejects.toThrow(/Production\/remote seeding blocked/i);

      process.env.NODE_ENV = 'development';
      process.env.MONGODB_URI = 'mongodb+srv://user:pass@prod-cluster.mongodb.net/kalka';
      expect(isRemoteDatabaseUri(process.env.MONGODB_URI)).toBe(true);
      expect(() => assertSafeSeedEnvironment()).toThrow(/Production\/remote seeding blocked/i);
      expect(() => assertSafeSeedEnvironment({ allowProduction: true })).not.toThrow();

      process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kalka_test';
      expect(isRemoteDatabaseUri(process.env.MONGODB_URI)).toBe(false);
      expect(() => assertSafeSeedEnvironment()).not.toThrow();
    });

    it('seedIndustries should touch ONLY Industry collection idempotently with $setOnInsert by default', async () => {
      process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kalka_test';
      const industryUpsertSpy = vi.spyOn(Industry, 'findOneAndUpdate').mockResolvedValue({} as any);
      vi.spyOn(Industry, 'countDocuments').mockResolvedValue(10);
      const serviceSpy = vi.spyOn(Service, 'findOneAndUpdate');
      const clientSpy = vi.spyOn(Client, 'findOneAndUpdate');
      const settingsSpy = vi.spyOn(Settings, 'findOneAndUpdate');

      const result = await seedIndustries();
      expect(result.processed).toBe(10);
      expect(industryUpsertSpy).toHaveBeenCalledTimes(10);
      expect(industryUpsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ slug: expect.any(String) }),
        expect.objectContaining({ $setOnInsert: expect.any(Object) }),
        expect.objectContaining({ upsert: true })
      );
      expect(serviceSpy).not.toHaveBeenCalled();
      expect(clientSpy).not.toHaveBeenCalled();
      expect(settingsSpy).not.toHaveBeenCalled();
    });

    it('seedDatabase should use $setOnInsert for Settings and Office so custom settings are never overwritten', async () => {
      process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kalka_test';
      vi.spyOn(Service, 'findOneAndUpdate').mockResolvedValue({} as any);
      vi.spyOn(Industry, 'findOneAndUpdate').mockResolvedValue({} as any);
      vi.spyOn(Industry, 'countDocuments').mockResolvedValue(10);
      vi.spyOn(Client, 'findOneAndUpdate').mockResolvedValue({} as any);
      const officeSpy = vi.spyOn(Office, 'findOneAndUpdate').mockResolvedValue({} as any);
      const settingsSpy = vi.spyOn(Settings, 'findOneAndUpdate').mockResolvedValue({} as any);

      await seedDatabase();

      expect(officeSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ $setOnInsert: expect.any(Object) }),
        expect.objectContaining({ upsert: true })
      );
      expect(settingsSpy).toHaveBeenCalledWith(
        {},
        expect.objectContaining({ $setOnInsert: expect.any(Object) }),
        expect.objectContaining({ upsert: true })
      );
    });

    it('inspectMigrationPlan and seedDatabase({ dryRun: true }) compare slugs without executing writes', async () => {
      process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/kalka_test';
      vi.spyOn(Service, 'find').mockReturnValue({
        select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([{ slug: 'public-relations' }]) }),
      } as any);
      vi.spyOn(Industry, 'find').mockReturnValue({
        select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([]) }),
      } as any);
      vi.spyOn(Client, 'find').mockReturnValue({
        select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([]) }),
      } as any);
      vi.spyOn(Office, 'find').mockReturnValue({
        select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([]) }),
      } as any);
      vi.spyOn(Settings, 'countDocuments').mockResolvedValue(1 as any);

      const upsertServiceSpy = vi.spyOn(Service, 'findOneAndUpdate');
      const upsertIndustrySpy = vi.spyOn(Industry, 'findOneAndUpdate');

      const plan = await inspectMigrationPlan({ dryRun: true });
      expect(plan.dryRun).toBe(true);
      expect(plan.databaseTarget).toBe('127.0.0.1:27017/kalka_test');
      expect(plan.collections.find((c) => c.collection === 'services')?.missingInsertCount).toBe(8);
      expect(plan.collections.find((c) => c.collection === 'industries')?.missingInsertCount).toBe(10);
      expect(plan.collections.find((c) => c.collection === 'settings')?.missingInsertCount).toBe(0);

      await seedDatabase({ dryRun: true, updatePolicy: 'overwrite' });
      const dryInd = await seedIndustries({ dryRun: true, updatePolicy: 'overwrite' });
      expect(dryInd.upserted).toBe(0);
      await seedClients({ dryRun: true, updatePolicy: 'overwrite' });
      expect(upsertServiceSpy).not.toHaveBeenCalled();
      expect(upsertIndustrySpy).not.toHaveBeenCalled();
    });
  });

  describe('Phase 2H — Security Boundary & Malformed Input Negative Paths', () => {
    it('rejects oversized JSON request payloads (>1MB) and malformed JSON cleanly without leaking stack traces', async () => {
      const oversizedMessage = 'A'.repeat(1_150_000);
      const oversizedRes = await request(app)
        .post('/api/contact')
        .set('Origin', 'http://localhost:3000')
        .send({
          fullName: 'Test User',
          email: 'test@enterprise.in',
          phone: '+919811111111',
          company: 'Enterprise',
          message: oversizedMessage,
          consent: true,
        });
      expect(oversizedRes.status).toBe(413);
      expect(JSON.stringify(oversizedRes.body)).not.toContain('node_modules');

      const malformedRes = await request(app)
        .post('/api/contact')
        .set('Origin', 'http://localhost:3000')
        .set('Content-Type', 'application/json')
        .send('{"fullName": "broken"');
      expect(malformedRes.status).toBe(400);
      expect(malformedRes.body.error.code).toBe('INVALID_JSON');
    });

    it('rejects invalid Mongo ObjectId parameters with 400 INVALID_IDENTIFIER across admin resources', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const endpoints = [
        '/api/admin/offices/not-a-valid-id',
        '/api/admin/leads/not-a-valid-id',
        '/api/admin/career-applications/not-a-valid-id',
        '/api/admin/media/not-a-valid-id',
      ];

      for (const endpoint of endpoints) {
        const res = await agent.get(endpoint);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('INVALID_IDENTIFIER');
      }
    });

    it('strips unknown prototype/NoSQL operator keys from validated JSON bodies before database writes', async () => {
      vi.spyOn(Lead, 'findOne').mockResolvedValue(null);
      vi.spyOn(emailService, 'notifyNewLead').mockResolvedValue();
      const createLeadSpy = vi.spyOn(Lead, 'create').mockResolvedValue({
        _id: '507f1f77bcf86cd799439099',
        fullName: 'Ananya Verma',
        email: 'ananya@enterprise.in',
        phone: '+919876543210',
        company: 'Media Group',
        message: 'Press briefing request for Q3.',
        consent: true,
        status: 'NEW',
      } as any);

      const res = await request(app)
        .post('/api/contact')
        .set('Origin', 'http://localhost:3000')
        .set('Content-Type', 'application/json')
        .send(
          JSON.stringify({
            fullName: 'Ananya Verma',
            email: 'ananya@enterprise.in',
            phone: '+919876543210',
            company: 'Media Group',
            message: 'Press briefing request for Q3.',
            consent: true,
            status: 'WON',
            isArchived: true,
            __proto__: { isAdmin: true },
            $where: '1 == 1',
          })
        );

      expect(res.status).toBe(201);
      expect(createLeadSpy).toHaveBeenCalledTimes(1);
      const writtenPayload = createLeadSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(writtenPayload.status).not.toBe('WON');
      expect(writtenPayload.isArchived).toBeUndefined();
      expect(writtenPayload.$where).toBeUndefined();
      expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
    });
  });
});
