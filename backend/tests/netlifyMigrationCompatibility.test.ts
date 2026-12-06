/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { User } from '../src/models/User';
import { Blog } from '../src/models/Blog';
import { Lead } from '../src/models/Lead';
import { CareerApplication } from '../src/models/CareerApplication';
import { authService } from '../src/modules/auth/auth.service';
import { resumeStorageService } from '../src/services/storage/resumeStorage.service';

const SYNTHETIC_NETLIFY_ORIGIN = 'https://kalka-staging.netlify.app';
const SYNTHETIC_PREVIEW_ORIGIN = 'https://deploy-preview-99--kalka-staging.netlify.app';

async function establishSessionOnApp(
  targetApp: ReturnType<typeof createApp>,
  options: { userId: string; email: string; role: 'SUPER_ADMIN' | 'EDITOR' }
) {
  const userDoc = {
    _id: options.userId,
    id: options.userId,
    googleId: `google_${options.userId}`,
    email: options.email,
    name: `Synthetic ${options.role}`,
    role: options.role,
    active: true,
    lastLoginAt: new Date(),
  };

  vi.spyOn(authService, 'exchangeCodeForGoogleProfile').mockResolvedValueOnce({
    googleId: userDoc.googleId,
    email: userDoc.email,
    name: userDoc.name,
  });
  vi.spyOn(authService, 'verifyAndSyncApprovedUser').mockResolvedValueOnce(userDoc as any);

  const agent = request.agent(targetApp);
  const initRes = await agent.get('/api/auth/google');
  expect(initRes.status).toBe(302);
  expect(initRes.headers.location).toContain('https://accounts.google.com/o/oauth2/v2/auth');
  const parsedAuthUrl = new URL(initRes.headers.location as string);
  expect(parsedAuthUrl.searchParams.get('redirect_uri')).toBe(
    `${SYNTHETIC_NETLIFY_ORIGIN}/api/auth/google/callback`
  );
  const state = parsedAuthUrl.searchParams.get('state') || '';

  const initCookies: string[] = Array.isArray(initRes.headers['set-cookie'])
    ? initRes.headers['set-cookie']
    : [String(initRes.headers['set-cookie'])];
  const nonceCookie = initCookies.find((c) => c.includes('kalka.oauth_nonce='));
  expect(nonceCookie).toBeDefined();
  expect(nonceCookie).toContain('Path=/api/auth');
  expect(nonceCookie).toContain('HttpOnly');
  expect(nonceCookie).toContain('SameSite=Lax');
  expect(nonceCookie).not.toContain('Domain=');

  const callbackRes = await agent.get(
    `/api/auth/google/callback?code=synthetic_code&state=${encodeURIComponent(state)}`
  );
  expect(callbackRes.status).toBe(302);
  expect(callbackRes.headers.location).toBe(`${SYNTHETIC_NETLIFY_ORIGIN}/admin`);
  expect(callbackRes.headers['cache-control']).toBe('private, no-store');

  const callbackCookies: string[] = Array.isArray(callbackRes.headers['set-cookie'])
    ? callbackRes.headers['set-cookie']
    : [String(callbackRes.headers['set-cookie'])];
  expect(callbackCookies.some((c) => c.includes('kalka.oauth_nonce='))).toBe(true);
  expect(callbackCookies.some((c) => c.includes('kalka.sid='))).toBe(true);

  return { agent, userDoc, initRes, callbackRes };
}

describe('Phase 4 Netlify Migration — Express Proxy, OAuth, Cache & Session Isolation', () => {
  const originalCorsOrigin = [...env.CORS_ORIGIN];
  const originalPreviewOrigins = [...env.CORS_PREVIEW_ORIGINS];
  const originalFrontendUrl = env.FRONTEND_URL;
  const originalCallbackUrl = env.GOOGLE_CALLBACK_URL;

  let netlifyApp: ReturnType<typeof createApp>;

  beforeEach(() => {
    vi.restoreAllMocks();
    env.CORS_ORIGIN = [SYNTHETIC_NETLIFY_ORIGIN];
    env.CORS_PREVIEW_ORIGINS = [];
    env.FRONTEND_URL = SYNTHETIC_NETLIFY_ORIGIN;
    env.GOOGLE_CALLBACK_URL = `${SYNTHETIC_NETLIFY_ORIGIN}/api/auth/google/callback`;
    netlifyApp = createApp();
  });

  afterEach(() => {
    resumeStorageService.setProviderOverrideForTest(null);
    env.CORS_ORIGIN = originalCorsOrigin;
    env.CORS_PREVIEW_ORIGINS = originalPreviewOrigins;
    env.FRONTEND_URL = originalFrontendUrl;
    env.GOOGLE_CALLBACK_URL = originalCallbackUrl;
  });

  it('preserves trusted Netlify origin CORS/CSRF, rejects arbitrary preview origins, and enforces cache safety', async () => {
    // 1. Health endpoint emits no-store cache headers cleanly
    const healthRes = await request(netlifyApp)
      .get('/api/health')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['cache-control']).toContain('no-store');
    expect(healthRes.headers['access-control-allow-origin']).toBe(SYNTHETIC_NETLIFY_ORIGIN);

    // 2. Arbitrary preview domain is blocked cleanly (never blanket *.netlify.app)
    const previewCorsRes = await request(netlifyApp)
      .get('/api/health')
      .set('Origin', SYNTHETIC_PREVIEW_ORIGIN);
    expect(previewCorsRes.status).toBe(403);
    expect(previewCorsRes.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');

    const previewPostRes = await request(netlifyApp)
      .post('/api/auth/logout')
      .set('Origin', SYNTHETIC_PREVIEW_ORIGIN);
    expect(previewPostRes.status).toBe(403);

    // 3. Spoofed X-Forwarded-Host header cannot bypass strict CSRF origin validation
    const spoofedRes = await request(netlifyApp)
      .post('/api/auth/logout')
      .set('X-Forwarded-Host', 'kalka-staging.netlify.app')
      .set('Host', 'kalka-staging.netlify.app');
    expect(spoofedRes.status).toBe(403);
    expect(spoofedRes.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');

    // 4. Public CMS GET preserves query params cleanly
    vi.spyOn(Blog, 'find').mockReturnValueOnce({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    } as any);
    vi.spyOn(Blog, 'countDocuments').mockResolvedValueOnce(0);

    const cmsRes = await request(netlifyApp)
      .get('/api/blogs?page=2&limit=5')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(cmsRes.status).toBe(200);
    expect(cmsRes.body.meta).toMatchObject({ page: 2, limit: 5, total: 0 });
  });

  it('keeps provider-disabled 503 responses and private resume download security headers intact under Netlify origin', async () => {
    // 1. Disabled public media upload returns explicit 503 MEDIA_STORAGE_DISABLED
    const { agent: superAgent, userDoc: superUser } = await establishSessionOnApp(netlifyApp, {
      userId: '507f1f77bcf86cd799439111',
      email: 'super_admin@kalka.co',
      role: 'SUPER_ADMIN',
    });

    vi.spyOn(User, 'findById').mockImplementation((() => Promise.resolve(superUser)) as any);

    const uploadRes = await superAgent
      .post('/api/admin/media-assets/upload')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(uploadRes.status).toBe(503);
    expect(uploadRes.body.error.code).toBe('MEDIA_STORAGE_DISABLED');
    expect(uploadRes.headers['cache-control']).toBe('private, no-store');

    // 2. Disabled career application multipart upload returns 503 RESUME_STORAGE_UNAVAILABLE
    const careerApplyRes = await request(netlifyApp)
      .post('/api/careers/pr-director/apply')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN)
      .field('fullName', 'Priya Nair')
      .attach('resume', Buffer.from('%PDF-1.4\n%%EOF', 'ascii'), 'resume.pdf');
    expect(careerApplyRes.status).toBe(503);
    expect(careerApplyRes.body.error.code).toBe('RESUME_STORAGE_UNAVAILABLE');

    // 3. Private resume download emits strict private, no-store & nosniff attachment headers
    const mem = resumeStorageService.getTestMemoryProvider();
    mem.clear();
    resumeStorageService.setProviderOverrideForTest(mem);
    const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF', 'ascii');
    const stored = await mem.putObject({
      careerId: '507f1f77bcf86cd799439188',
      file: {
        buffer: pdfBuf,
        originalFilename: 'candidate_cv.pdf',
        mimeType: 'application/pdf',
        sizeBytes: pdfBuf.length,
        sha256: 'a'.repeat(64),
      },
    });

    vi.spyOn(CareerApplication, 'findById').mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: '507f1f77bcf86cd799439199',
          applicationRef: 'KALKA-APP-2026-001',
          resume: {
            provider: stored.provider,
            objectKey: stored.objectKey,
            originalFilename: stored.originalFilename,
          },
        }),
      }),
    } as any);

    const pdfRes = await superAgent
      .get('/api/admin/career-applications/507f1f77bcf86cd799439199/resume')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.headers['content-disposition']).toBe(
      'attachment; filename="KALKA-APP-2026-001-candidate_cv.pdf"'
    );
    expect(pdfRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pdfRes.headers['cache-control']).toBe('private, no-store');
  });

  it('enforces two-session isolation (Session A vs Session B) with non-cacheable admin JSON and isolated logout', async () => {
    const usersById: Record<string, any> = {};
    vi.spyOn(User, 'findById').mockImplementation(((id: string) =>
      Promise.resolve(usersById[String(id)] || null)
    ) as any);

    // Session A: SUPER_ADMIN
    const sessionA = await establishSessionOnApp(netlifyApp, {
      userId: '507f1f77bcf86cd799439201',
      email: 'super_admin@kalka.co',
      role: 'SUPER_ADMIN',
    });
    usersById['507f1f77bcf86cd799439201'] = sessionA.userDoc;

    // Session B: Unauthenticated / EDITOR session
    const unauthenticatedClient = request(netlifyApp);
    const unauthLeads = await unauthenticatedClient
      .get('/api/admin/leads')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(unauthLeads.status).toBe(401);
    expect(unauthLeads.headers['cache-control']).toBe('private, no-store');

    const sessionB = await establishSessionOnApp(netlifyApp, {
      userId: '507f1f77bcf86cd799439202',
      email: 'editor@kalka.co',
      role: 'EDITOR',
    });
    usersById['507f1f77bcf86cd799439202'] = sessionB.userDoc;

    // Session A has privileged lead access; responses carry Cache-Control: private, no-store
    vi.spyOn(Lead, 'find').mockReturnValueOnce({
      populate: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{ _id: 'lead-1', fullName: 'Confidential Inquiry', email: 'vip@client.co' }]),
    } as any);
    vi.spyOn(Lead, 'countDocuments').mockResolvedValueOnce(1);

    const sessionALeads = await sessionA.agent
      .get('/api/admin/leads')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(sessionALeads.status).toBe(200);
    expect(sessionALeads.body.data).toHaveLength(1);
    expect(sessionALeads.headers['cache-control']).toBe('private, no-store');

    // Session B (EDITOR) cannot read Session A's leads or Settings
    const sessionBLeads = await sessionB.agent
      .get('/api/admin/leads')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(sessionBLeads.status).toBe(403);
    expect(sessionBLeads.body.error.code).toBe('FORBIDDEN');
    expect(sessionBLeads.headers['cache-control']).toBe('private, no-store');

    // Logging out Session A revokes Session A only while keeping Session B cleanly separated
    const logoutARes = await sessionA.agent
      .post('/api/auth/logout')
      .set('Origin', SYNTHETIC_NETLIFY_ORIGIN);
    expect(logoutARes.status).toBe(200);
    expect(logoutARes.headers['cache-control']).toBe('private, no-store');

    const meAAfter = await sessionA.agent.get('/api/auth/me');
    expect(meAAfter.status).toBe(401);

    const meBAfter = await sessionB.agent.get('/api/auth/me');
    expect(meBAfter.status).toBe(200);
    expect(meBAfter.body.data.role).toBe('EDITOR');
  });
});
