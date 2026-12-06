import { afterEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../src/app';
import { env } from '../src/config/env';

describe('Health and System Endpoints', () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalEmailEnabled = env.EMAIL_ENABLED;
  const originalMediaProvider = env.MEDIA_STORAGE_PROVIDER;
  const originalResumeProvider = env.RESUME_STORAGE_PROVIDER;

  const originalDbDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'db');

  afterEach(() => {
    (env as { NODE_ENV: string }).NODE_ENV = originalNodeEnv;
    (env as { EMAIL_ENABLED: boolean }).EMAIL_ENABLED = originalEmailEnabled;
    (env as { MEDIA_STORAGE_PROVIDER: string }).MEDIA_STORAGE_PROVIDER = originalMediaProvider;
    (env as { RESUME_STORAGE_PROVIDER: string }).RESUME_STORAGE_PROVIDER = originalResumeProvider;
    if (originalDbDescriptor) {
      Object.defineProperty(mongoose.connection, 'db', originalDbDescriptor);
    } else {
      delete (mongoose.connection as { db?: unknown }).db;
    }
    vi.restoreAllMocks();
  });

  it('GET / should return 200 with API welcome info', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toContain('Kalka Co.');
    expect(res.body.data.version).toBe('1.0.0');
  });

  it('GET /api/health should return 200 with test-mode ready status and no-store cache headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body.success).toBe(true);
    expect(res.body.data.ready).toBe(true);
    expect(res.body.data.readiness).toBe('ready');
    expect(res.body.data.status).toBe('healthy');
    expect(res.body.data.uptime).toBeTypeOf('number');
    expect(res.body.data.timestamp).toBeDefined();
  });

  it('GET /api/health returns 200 ready when database is connected even with optional providers disabled', async () => {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    (env as { EMAIL_ENABLED: boolean }).EMAIL_ENABLED = false;
    (env as { MEDIA_STORAGE_PROVIDER: string }).MEDIA_STORAGE_PROVIDER = 'disabled';
    (env as { RESUME_STORAGE_PROVIDER: string }).RESUME_STORAGE_PROVIDER = 'disabled';

    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(1);

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body.success).toBe(true);
    expect(res.body.data.ready).toBe(true);
    expect(res.body.data.readiness).toBe('ready');
    expect(res.body.data.status).toBe('healthy');
    expect(res.body.data.database).toBe('connected');
  });

  it('GET /api/health returns HTTP 503 with DATABASE_UNAVAILABLE when database is disconnected in non-test environments', async () => {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(0);

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body.success).toBe(false);
    expect(res.body.data.ready).toBe(false);
    expect(res.body.data.readiness).toBe('unavailable');
    expect(res.body.data.status).toBe('unavailable');
    expect(res.body.data.database).toBe('disconnected');
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('mongodb');
    expect(serialized).not.toContain('SESSION_SECRET');
  });

  it('GET /api/health returns HTTP 503 if database ping fails despite readyState 1', async () => {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(1);
    const pingMock = vi.fn().mockRejectedValue(new Error('socket timeout'));
    Object.defineProperty(mongoose.connection, 'db', {
      configurable: true,
      get: () => ({
        admin: () => ({ ping: pingMock }),
      }),
    });

    const res = await request(app).get('/api/health');
    expect(pingMock).toHaveBeenCalledTimes(1);
    expect(pingMock).toHaveBeenCalledWith({ maxTimeMS: 600 });
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.ready).toBe(false);
    expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('GET /api/health bounds stalled database ping cleanly and coalesces concurrent checks into a single in-flight ping', async () => {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(1);

    let resolvePing!: () => void;
    const pingMock = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePing = resolve;
        })
    );
    Object.defineProperty(mongoose.connection, 'db', {
      configurable: true,
      get: () => ({
        admin: () => ({ ping: pingMock }),
      }),
    });

    // Fire 3 concurrent readiness checks during a stalled driver ping -> only 1 driver ping executes
    const responses = await Promise.all([
      request(app).get('/api/health'),
      request(app).get('/api/health'),
      request(app).get('/api/health'),
    ]);

    expect(pingMock).toHaveBeenCalledTimes(1);
    expect(pingMock).toHaveBeenCalledWith({ maxTimeMS: 600 });
    for (const res of responses) {
      expect(res.status).toBe(503);
      expect(res.body.success).toBe(false);
      expect(res.body.data.ready).toBe(false);
      expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    }

    // Settle underlying driver promise cleanly so in-flight lock releases without leak
    resolvePing();
    await new Promise((r) => setTimeout(r, 10));
  });

  it('GET /api/health retains shared inFlightDbPing across sequential 600ms timeout windows until settlement and permits fresh ping afterward', async () => {
    (env as { NODE_ENV: string }).NODE_ENV = 'production';
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(1);

    let callCount = 0;
    let resolveFirstPing!: () => void;
    const pingMock = vi.fn(() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<void>((resolve) => {
          resolveFirstPing = resolve;
        });
      }
      return Promise.resolve();
    });

    Object.defineProperty(mongoose.connection, 'db', {
      configurable: true,
      get: () => ({
        admin: () => ({ ping: pingMock }),
      }),
    });

    // Window #1: exceeds 600ms -> returns 503 while underlying ping #1 is still in flight
    const res1 = await request(app).get('/api/health');
    expect(res1.status).toBe(503);
    expect(pingMock).toHaveBeenCalledTimes(1);

    // Window #2 (after Window #1 returned): attaches to same unresolved inFlightDbPing instead of starting ping #2
    const res2 = await request(app).get('/api/health');
    expect(res2.status).toBe(503);
    expect(pingMock).toHaveBeenCalledTimes(1);

    // Underlying ping #1 finally settles -> releases lock
    resolveFirstPing();
    await new Promise((r) => setTimeout(r, 20));

    // Legitimate subsequent readiness probe starts ping #2 and returns 200 ready
    const res3 = await request(app).get('/api/health');
    expect(res3.status).toBe(200);
    expect(res3.body.data.ready).toBe(true);
    expect(pingMock).toHaveBeenCalledTimes(2);
  });
});
