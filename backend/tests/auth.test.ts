/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';
import { User } from '../src/models/User';
import { authService } from '../src/modules/auth/auth.service';
import { generateOAuthState } from '../src/modules/auth/oauthState';
import { hasPermission, getRolePermissions } from '../src/modules/auth/permissions';
import { env } from '../src/config/env';
import { AppError } from '../src/utils/appError';
import { createAuthenticatedSession } from './helpers/sessionTestHelper';

describe('Google OAuth & Authentication Module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('GET /api/auth/google (Initiation)', () => {
    it('should redirect to Google OAuth with state, client_id, and redirect_uri', async () => {
      const res = await request(app).get('/api/auth/google');
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('https://accounts.google.com/o/oauth2/v2/auth');
      expect(res.headers.location).toContain('client_id=');
      expect(res.headers.location).toContain('redirect_uri=');
      expect(res.headers.location).toContain('state=');
      expect(res.headers.location).toContain('scope=openid+email+profile');

      // Verify kalka.oauth_nonce cookie is set with SameSite=Lax and Path=/api/auth
      const cookies = res.headers['set-cookie'] || [];
      const nonceCookie = cookies.find((c: string) => c.includes('kalka.oauth_nonce='));
      expect(nonceCookie).toBeDefined();
      expect(nonceCookie).toContain('Path=/api/auth');
      expect(nonceCookie).toContain('HttpOnly');
      expect(nonceCookie).toContain('SameSite=Lax');
    });
  });

  describe('GET /api/auth/google/callback (Callback Validation)', () => {
    it('should redirect to error if code or state is missing', async () => {
      const res = await request(app).get('/api/auth/google/callback');
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/admin/login?error=missing_credentials');
    });

    it('should redirect to error on OAuth state mismatch (CSRF protection)', async () => {
      const res = await request(app)
        .get('/api/auth/google/callback?code=mock_code&state=invalid_state')
        .set('Cookie', ['kalka.sid=some_session']);
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/admin/login?error=invalid_state');
    });

    it('should reject valid HMAC state if kalka.oauth_nonce cookie is missing (Login CSRF defense)', async () => {
      const { state } = generateOAuthState(env.SESSION_SECRET);
      // Valid HMAC state provided, but NO browser nonce cookie sent
      const res = await request(app)
        .get(`/api/auth/google/callback?code=mock_code&state=${state}`);
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/admin/login?error=invalid_state');
    });

    it('should reject valid HMAC state if kalka.oauth_nonce cookie belongs to a different session (Mismatched transaction)', async () => {
      const { state } = generateOAuthState(env.SESSION_SECRET);
      const wrongNonce = '1111111111111111111111111111111111111111111111111111111111111111';
      const res = await request(app)
        .get(`/api/auth/google/callback?code=mock_code&state=${state}`)
        .set('Cookie', [`kalka.oauth_nonce=${wrongNonce}`]);
      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('/admin/login?error=invalid_state');
    });

    it('should accept matching nonce and proceed past state validation, then clear nonce cookie', async () => {
      const { state, nonce } = generateOAuthState(env.SESSION_SECRET);
      const exchangeSpy = vi
        .spyOn(authService, 'exchangeCodeForGoogleProfile')
        .mockRejectedValue(
          new AppError('Failed to exchange authorization code with Google', 401, 'OAUTH_EXCHANGE_FAILED')
        );

      const res = await request(app)
        .get(`/api/auth/google/callback?code=mock_code&state=${state}`)
        .set('Cookie', [`kalka.oauth_nonce=${nonce}`]);
      expect(res.status).toBe(302);
      expect(exchangeSpy).toHaveBeenCalledWith('mock_code');
      // Fails at auth exchange (mocked Google rejection), NOT invalid_state
      expect(res.headers.location).toContain('/admin/login?error=auth_failed');

      // Verify kalka.oauth_nonce cookie is cleared
      const cookies = res.headers['set-cookie'] || [];
      const clearedNonce = cookies.find((c: string) => c.includes('kalka.oauth_nonce='));
      expect(clearedNonce).toBeDefined();
    });

    it('should reject unapproved email not in ADMIN_ALLOWED_EMAILS', async () => {
      await expect(
        authService.verifyAndSyncApprovedUser({
          googleId: '12345',
          email: 'stranger@gmail.com',
          name: 'Stranger',
        })
      ).rejects.toThrow(/Access denied/);
    });

    it('should reject deactivated/disabled user accounts', async () => {
      vi.spyOn(User, 'findOne').mockResolvedValue({
        _id: 'user_disabled_id',
        email: 'admin@kalka.co',
        active: false,
        role: 'EDITOR',
      } as any);

      await expect(
        authService.verifyAndSyncApprovedUser({
          googleId: '12345',
          email: 'admin@kalka.co',
          name: 'Disabled Admin',
        })
      ).rejects.toThrow(/deactivated/);
    });

    it('should preserve existing user role on login without overwriting', async () => {
      const saveSpy = vi.fn().mockResolvedValue(true);
      vi.spyOn(User, 'findOne').mockResolvedValue({
        _id: 'existing_user_id',
        googleId: 'existing_google_id',
        email: 'admin@kalka.co',
        name: 'Existing Admin',
        role: 'LEAD_MANAGER',
        active: true,
        save: saveSpy,
      } as any);

      const user = await authService.verifyAndSyncApprovedUser({
        googleId: 'existing_google_id',
        email: 'admin@kalka.co',
        name: 'Updated Name',
      });

      expect(user.role).toBe('LEAD_MANAGER');
      expect(saveSpy).toHaveBeenCalled();
    });

    it('should provision first approved user as SUPER_ADMIN', async () => {
      vi.spyOn(User, 'findOne').mockResolvedValue(null);
      vi.spyOn(User, 'countDocuments').mockResolvedValue(0);
      const createSpy = vi.spyOn(User, 'create').mockImplementation((data: any) =>
        Promise.resolve({ ...data, _id: 'new_super_admin_id' } as any)
      );

      const user = await authService.verifyAndSyncApprovedUser({
        googleId: 'new_google_id',
        email: 'admin@kalka.co',
        name: 'First Admin',
      });

      expect(user.role).toBe('SUPER_ADMIN');
      expect(createSpy).toHaveBeenCalled();
    });
  });

  describe('GET /api/auth/me (Current User Profile)', () => {
    it('should return 401 UNAUTHORIZED when no session exists', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('POST /api/auth/logout (Session Invalidation & CSRF)', () => {
    it('should successfully clear session and return success envelope with trusted Origin', async () => {
      const res = await request(app)
        .post('/api/auth/logout')
        .set('Origin', 'http://localhost:3000');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.loggedOut).toBe(true);
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('should accept trusted Referer when Origin header is omitted', async () => {
      const res = await request(app)
        .post('/api/auth/logout')
        .set('Referer', 'https://kalka-ten.vercel.app/admin');
      expect(res.status).toBe(200);
      expect(res.body.data.loggedOut).toBe(true);
    });

    it('should reject logout when both Origin and Referer headers are missing', async () => {
      const res = await request(app).post('/api/auth/logout');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');
    });

    it('should reject logout from untrusted Origin, Origin: null, or untrusted Referer with 403', async () => {
      const untrustedRes = await request(app)
        .post('/api/auth/logout')
        .set('Origin', 'https://evil-attacker.vercel.app');
      expect(untrustedRes.status).toBe(403);
      expect(untrustedRes.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');

      const nullRes = await request(app)
        .post('/api/auth/logout')
        .set('Origin', 'null');
      expect(nullRes.status).toBe(403);
      expect(nullRes.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');

      const badRefererRes = await request(app)
        .post('/api/auth/logout')
        .set('Referer', 'https://evil-attacker.vercel.app/attack');
      expect(badRefererRes.status).toBe(403);
      expect(badRefererRes.body.error.code).toBe('CSRF_ORIGIN_INVALID');
    });

    it('should destroy active session on logout so subsequent /me returns 401', async () => {
      const { agent } = await createAuthenticatedSession({ role: 'SUPER_ADMIN' });

      const meBefore = await agent.get('/api/auth/me');
      expect(meBefore.status).toBe(200);

      const logoutRes = await agent
        .post('/api/auth/logout')
        .set('Origin', 'https://kalka-ten.vercel.app');
      expect(logoutRes.status).toBe(200);

      const meAfter = await agent.get('/api/auth/me');
      expect(meAfter.status).toBe(401);
    });

    it('should immediately revoke an active session with 403 and clear cookie if email is removed from ADMIN_ALLOWED_EMAILS', async () => {
      const { agent } = await createAuthenticatedSession({
        role: 'EDITOR',
        email: 'editor@kalka.co',
      });

      const okBefore = await agent.get('/api/auth/me');
      expect(okBefore.status).toBe(200);

      // Simulate administrator account still active in DB, but removed from ADMIN_ALLOWED_EMAILS
      vi.spyOn(User, 'findById').mockResolvedValueOnce({
        _id: '507f1f77bcf86cd799439011',
        id: '507f1f77bcf86cd799439011',
        email: 'removed@kalka.co',
        name: 'Removed Admin',
        role: 'SUPER_ADMIN',
        active: true,
      } as any);

      const revokedRes = await agent.get('/api/admin/users');
      expect(revokedRes.status).toBe(403);
      expect(revokedRes.body.error.code).toBe('UNAUTHORIZED_ADMIN');
      const clearedCookie = (revokedRes.headers['set-cookie'] || []).find((c: string) =>
        c.includes('kalka.sid=')
      );
      expect(clearedCookie).toBeDefined();

      // Session destroyed in store: subsequent call is now unauthenticated
      const afterRevoke = await agent.get('/api/auth/me');
      expect(afterRevoke.status).toBe(401);
      expect(afterRevoke.body.error.code).toBe('UNAUTHORIZED');
    });

    it('should accept case-normalized allowlisted email in active session middleware', async () => {
      const { agent } = await createAuthenticatedSession({
        role: 'EDITOR',
        email: 'ADMIN@KALKA.CO',
      });
      const res = await agent.get('/api/auth/me');
      expect(res.status).toBe(200);
    });

    it('should still reject removed administrator with 403 and clear cookie even if session destroy errors', async () => {
      const { agent } = await createAuthenticatedSession({
        role: 'EDITOR',
        email: 'editor@kalka.co',
      });

      const storeError = new Error('Simulated store unavailable');
      vi.spyOn(User, 'findById').mockResolvedValueOnce({
        _id: '507f1f77bcf86cd799439011',
        id: '507f1f77bcf86cd799439011',
        email: 'removed@kalka.co',
        name: 'Removed Admin',
        role: 'EDITOR',
        active: true,
      } as any);

      // Inject failing destroy via express-session store mock on MemoryStore.prototype.destroy
      const { MemoryStore } = await import('express-session');
      const destroySpy = vi
        .spyOn(MemoryStore.prototype, 'destroy')
        .mockImplementationOnce((_sid, cb) => cb?.(storeError));

      const res = await agent.get('/api/auth/me');
      expect(destroySpy).toHaveBeenCalled();
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('UNAUTHORIZED_ADMIN');
      const clearedCookie = (res.headers['set-cookie'] || []).find((c: string) =>
        c.includes('kalka.sid=')
      );
      expect(clearedCookie).toBeDefined();
    });

    it('should time out stalled session store destroy cleanly and still return 403 with cleared cookie', async () => {
      const { agent } = await createAuthenticatedSession({
        role: 'EDITOR',
        email: 'editor@kalka.co',
      });

      vi.spyOn(User, 'findById').mockResolvedValueOnce({
        _id: '507f1f77bcf86cd799439011',
        id: '507f1f77bcf86cd799439011',
        email: 'removed@kalka.co',
        name: 'Removed Admin',
        role: 'EDITOR',
        active: true,
      } as any);

      const { MemoryStore } = await import('express-session');
      let lateCallback: ((err?: unknown) => void) | undefined;
      const stalledDestroySpy = vi
        .spyOn(MemoryStore.prototype, 'destroy')
        .mockImplementationOnce((_sid, cb) => {
          lateCallback = cb; // deliberately never invokes callback promptly
        });

      const res = await agent.get('/api/auth/me');
      expect(stalledDestroySpy).toHaveBeenCalled();
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('UNAUTHORIZED_ADMIN');
      // Invoking late callback afterward must remain a safe no-op
      expect(() => lateCallback?.(null)).not.toThrow();
    });
  });

  describe('RBAC & Permissions Matrix', () => {
    it('SUPER_ADMIN should hold all permissions including leads:delete', () => {
      const permissions = getRolePermissions('SUPER_ADMIN');
      expect(permissions).toContain('content:publish');
      expect(permissions).toContain('users:manage');
      expect(permissions).toContain('settings:manage');
      expect(permissions).toContain('leads:manage');
      expect(permissions).toContain('leads:delete');
      expect(permissions).toContain('careers:manage');
    });

    it('EDITOR should have content:edit but NOT users:manage or content:publish', () => {
      expect(hasPermission('EDITOR', 'content:edit')).toBe(true);
      expect(hasPermission('EDITOR', 'content:view')).toBe(true);
      expect(hasPermission('EDITOR', 'content:publish')).toBe(false);
      expect(hasPermission('EDITOR', 'users:manage')).toBe(false);
    });

    it('LEAD_MANAGER should have leads:view and leads:manage but NOT leads:delete', () => {
      expect(hasPermission('LEAD_MANAGER', 'leads:view')).toBe(true);
      expect(hasPermission('LEAD_MANAGER', 'leads:manage')).toBe(true);
      expect(hasPermission('LEAD_MANAGER', 'leads:delete')).toBe(false);
      expect(hasPermission('LEAD_MANAGER', 'content:edit')).toBe(false);
      expect(hasPermission('LEAD_MANAGER', 'users:manage')).toBe(false);
    });

    it('HR_MANAGER should only have careers permissions', () => {
      expect(hasPermission('HR_MANAGER', 'careers:manage')).toBe(true);
      expect(hasPermission('HR_MANAGER', 'leads:manage')).toBe(false);
    });
  });
});
