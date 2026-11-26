/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { vi } from 'vitest';
import { app } from '../../src/app';
import { User, UserRole } from '../../src/models/User';
import { authService } from '../../src/modules/auth/auth.service';

export interface TestSessionOptions {
  role: UserRole;
  active?: boolean;
  userId?: string;
  email?: string;
  name?: string;
}

/**
 * Test-only helper that establishes a real express-session cookie in MemoryStore
 * by driving the OAuth callback flow with mocked Google/DB collaborators.
 * Uses zero production auth bypasses.
 */
export async function createAuthenticatedSession(options: TestSessionOptions) {
  const userId = options.userId || '507f1f77bcf86cd799439011';
  const email = options.email || `${options.role.toLowerCase()}@kalka.co`;
  const name = options.name || `Test ${options.role}`;
  let isActive = options.active ?? true;

  const buildUserDoc = () => ({
    _id: userId,
    id: userId,
    googleId: `google_${userId}`,
    email,
    name,
    role: options.role,
    active: isActive,
    lastLoginAt: new Date(),
  });

  vi.spyOn(User, 'findById').mockImplementation((() =>
    Promise.resolve(buildUserDoc())
  ) as any);

  const exchangeSpy = vi
    .spyOn(authService, 'exchangeCodeForGoogleProfile')
    .mockResolvedValue({
      googleId: `google_${userId}`,
      email,
      name,
    });

  const syncSpy = vi
    .spyOn(authService, 'verifyAndSyncApprovedUser')
    .mockResolvedValue(buildUserDoc() as any);

  const agent = request.agent(app);
  const initRes = await agent.get('/api/auth/google');
  const location = initRes.headers.location as string;
  const parsedUrl = new URL(location);
  const state = parsedUrl.searchParams.get('state');
  if (!state) {
    throw new Error('Failed to extract OAuth state during test session initialization');
  }

  const callbackRes = await agent.get(
    `/api/auth/google/callback?code=mock_test_code&state=${encodeURIComponent(state)}`
  );
  if (callbackRes.status !== 302 || !String(callbackRes.headers.location).endsWith('/admin')) {
    throw new Error(`Unexpected test login callback redirect: ${callbackRes.headers.location}`);
  }

  exchangeSpy.mockRestore();
  syncSpy.mockRestore();

  return {
    agent,
    user: buildUserDoc(),
    setActive(nextActive: boolean) {
      isActive = nextActive;
    },
  };
}
