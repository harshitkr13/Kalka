/* eslint-disable @typescript-eslint/no-explicit-any */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getApiBaseUrl, normalizeServerApiBaseUrl, resolveApiUrl } from '@/lib/apiBase';
import { getGoogleLoginUrl } from '@/lib/auth';
import {
  backendAvailabilityCoordinator,
  createBackendAvailabilityCoordinator,
} from '@/lib/availability/backendAvailability';

/**
 * Starts a minimal local HTTP upstream + lightweight Node HTTP reverse proxy
 * to verify Phase 4 proxy contract semantics locally.
 * Clearly represents local Node proxy simulation, not live Netlify Edge CDN behavior.
 */
async function startLocalProxyHarness() {
  const receivedRequests: Array<{
    method: string;
    url: string;
    headers: http.IncomingHttpHeaders;
    bodyBuffer: Buffer;
  }> = [];

  const upstreamServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const bodyBuffer = Buffer.concat(chunks);
      const reqUrl = req.url || '/';
      receivedRequests.push({
        method: req.method || 'GET',
        url: reqUrl,
        headers: req.headers,
        bodyBuffer,
      });

      const parsed = new URL(reqUrl, 'http://127.0.0.1');

      if (parsed.pathname === '/api/health') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ success: true, data: { ready: true, readiness: 'ready', status: 'healthy' } }));
        return;
      }

      if (parsed.pathname === '/api/news') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: [], meta: { page: Number(parsed.searchParams.get('page') || 1) } }));
        return;
      }

      if (parsed.pathname === '/api/contact' && req.method === 'POST') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { echoBody: bodyBuffer.toString('utf8') } }));
        return;
      }

      if (parsed.pathname === '/api/auth/google') {
        res.writeHead(302, {
          Location: 'https://accounts.google.com/o/oauth2/v2/auth?state=synthetic_state',
          'Set-Cookie': [
            'kalka.oauth_nonce=nonce123; Path=/api/auth; HttpOnly; Secure; SameSite=Lax',
            'kalka.sid=sid_init; Path=/; HttpOnly; Secure; SameSite=None',
          ],
          'Cache-Control': 'private, no-store',
        });
        res.end();
        return;
      }

      if (parsed.pathname === '/api/auth/google/callback') {
        res.writeHead(302, {
          Location: 'https://kalka-staging.netlify.app/admin',
          'Set-Cookie': [
            'kalka.oauth_nonce=; Path=/api/auth; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax',
            'kalka.sid=sid_authenticated; Path=/; HttpOnly; Secure; SameSite=None',
          ],
          'Cache-Control': 'private, no-store',
        });
        res.end();
        return;
      }

      if (parsed.pathname === '/api/auth/me') {
        const cookie = req.headers.cookie || '';
        if (!cookie.includes('kalka.sid=sid_authenticated')) {
          res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
          res.end(JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
        res.end(JSON.stringify({ success: true, data: { email: 'admin@kalka.co' } }));
        return;
      }

      if (parsed.pathname === '/api/auth/logout' && req.method === 'POST') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'private, no-store',
          'Set-Cookie': 'kalka.sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None',
        });
        res.end(JSON.stringify({ success: true, data: { loggedOut: true } }));
        return;
      }

      if (parsed.pathname === '/api/rate-limited') {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '60' });
        res.end(JSON.stringify({ success: false, error: { code: 'RATE_LIMIT_EXCEEDED' } }));
        return;
      }

      if (parsed.pathname === '/api/provider-disabled') {
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
        res.end(JSON.stringify({ success: false, error: { code: 'RESUME_STORAGE_UNAVAILABLE' } }));
        return;
      }

      if (parsed.pathname === '/api/cold-start') {
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, error: { code: 'DATABASE_UNAVAILABLE' } }));
        return;
      }

      if (parsed.pathname === '/api/admin/career-applications/app-1/resume') {
        const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF', 'ascii');
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="KALKA-APP-1-resume.pdf"',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
          'Content-Length': String(pdfPayload.length),
        });
        res.end(pdfPayload);
        return;
      }

      if (parsed.pathname === '/api/careers/pr-lead/apply' && req.method === 'POST') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: false,
            error: { code: 'RESUME_STORAGE_UNAVAILABLE' },
            echoedBytes: bodyBuffer.length,
            echoedContentType: req.headers['content-type'] || '',
          })
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false }));
    });
  });

  await new Promise<void>((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve));
  const upstreamPort = (upstreamServer.address() as any).port;

  // Simulated reverse proxy mirroring `/api/*` -> `http://127.0.0.1:<upstreamPort>/api/:splat`
  const proxyServer = http.createServer((clientReq, clientRes) => {
    const incomingUrl = clientReq.url || '/';
    if (!incomingUrl.startsWith('/api/')) {
      clientRes.writeHead(200, { 'Content-Type': 'text/plain' });
      clientRes.end('NEXTJS_ORIGIN_ROUTE');
      return;
    }

    const forwardHeaders: http.OutgoingHttpHeaders = { ...clientReq.headers };
    forwardHeaders.host = `127.0.0.1:${upstreamPort}`;
    forwardHeaders['x-forwarded-host'] = clientReq.headers.host || '127.0.0.1';
    forwardHeaders['x-forwarded-proto'] = 'https';

    const upstreamReq = http.request(
      {
        hostname: '127.0.0.1',
        port: upstreamPort,
        path: incomingUrl,
        method: clientReq.method,
        headers: forwardHeaders,
      },
      (upstreamRes) => {
        clientRes.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
        upstreamRes.pipe(clientRes);
      }
    );

    clientReq.pipe(upstreamReq);
  });

  await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyPort = (proxyServer.address() as any).port;

  const close = async () => {
    await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
    await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
  };

  return { proxyBaseUrl: `http://127.0.0.1:${proxyPort}`, receivedRequests, close };
}

describe('Phase 4 Netlify Hosting Compatibility & Origin Separation', () => {
  const originalLocation = window.location;
  const originalInternalUrl = process.env.INTERNAL_API_URL;
  const originalPublicUrl = process.env.NEXT_PUBLIC_API_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    if (originalInternalUrl !== undefined) process.env.INTERNAL_API_URL = originalInternalUrl;
    else delete process.env.INTERNAL_API_URL;
    if (originalPublicUrl !== undefined) process.env.NEXT_PUBLIC_API_URL = originalPublicUrl;
    else delete process.env.NEXT_PUBLIC_API_URL;
    if (originalNodeEnv !== undefined) (process.env as any).NODE_ENV = originalNodeEnv;
    else delete (process.env as any).NODE_ENV;
    backendAvailabilityCoordinator.destroy();
  });

  it('forces same-origin /api for both API clients and readiness coordinator on hosted Netlify domains', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'kalka-staging.netlify.app', origin: 'https://kalka-staging.netlify.app' },
    });

    // Even if NEXT_PUBLIC_API_URL is misconfigured or points externally, non-local browsers must use `/api`
    process.env.NEXT_PUBLIC_API_URL = 'https://kalka-backend.onrender.com/api';
    expect(getApiBaseUrl()).toBe('/api');
    expect(getGoogleLoginUrl()).toBe('/api/auth/google');

    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:5000/api';
    expect(getApiBaseUrl()).toBe('/api');

    const requestedUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      requestedUrls.push(String(input));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: { ready: true, readiness: 'ready', status: 'healthy', timestamp: '2026-12-01T00:00:00Z', uptime: 10, environment: 'production', database: 'connected' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchSpy as unknown as typeof fetch,
    });
    const res = await coordinator.ensureReady();
    expect(res.ready).toBe(true);
    expect(requestedUrls).toEqual(['/api/health']);
    coordinator.destroy();
  });

  it('normalizes localhost/127.0.0.1 browser dev URLs, prevents duplicate /api/api paths, and enforces strict server SSR rules', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: '127.0.0.1' },
    });

    process.env.NEXT_PUBLIC_API_URL = 'http://127.0.0.1:5000/';
    expect(getApiBaseUrl()).toBe('http://127.0.0.1:5000/api');

    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:5000/api/api///';
    expect(getApiBaseUrl()).toBe('http://localhost:5000/api');

    process.env.NEXT_PUBLIC_API_URL = '/api/';
    expect(getApiBaseUrl()).toBe('/api');

    expect(resolveApiUrl('/api', '/api/health')).toBe('/api/health');
    expect(resolveApiUrl('https://kalka-backend.onrender.com/api/', '/api/services?page=2&limit=5')).toBe(
      'https://kalka-backend.onrender.com/api/services?page=2&limit=5'
    );
    expect(resolveApiUrl('/api', '/careers/pr-%26-comms/apply')).toBe('/api/careers/pr-%26-comms/apply');
    expect(resolveApiUrl('/api', '/news?search=v1.2')).toBe('/api/news?search=v1.2');
    expect(resolveApiUrl('/api', '/projects/kalka.co-rebrand?tag=v2.1')).toBe('/api/projects/kalka.co-rebrand?tag=v2.1');
    expect(() => resolveApiUrl('/api', '//evil.example.com/steal')).toThrow(/Relative API endpoint/);
    expect(() => resolveApiUrl('/api', '///outside.example.com/steal')).toThrow(/Relative API endpoint/);
    expect(() => resolveApiUrl('/api', '/../../admin/users')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/%2e%2e/admin/users')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/.%2e/admin/users')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/%2e./admin/users')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/%2E%2e/admin/users')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/%2e%2e%2fadmin')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/foo%2F..')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/%2e%2e%5Cadmin')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/%252e%252e/admin')).toThrow(/path traversal/);
    expect(() => resolveApiUrl('/api', '/admin\\users')).toThrow(/Invalid characters/);
    expect(() => resolveApiUrl('/api', '/news\u0000')).toThrow(/Invalid characters/);

    // Error thrown by URL resolver never leaves availability coordinator stuck in 'checking', and retry() recovers once fixed
    let shouldFailBaseUrl = true;
    const retryFetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: { ready: true, readiness: 'ready', status: 'healthy', timestamp: '2026-12-01T00:00:00Z', uptime: 10, environment: 'production', database: 'connected' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const failingCoordinator = createBackendAvailabilityCoordinator({
      getBaseUrl: () => {
        if (shouldFailBaseUrl) {
          throw new Error('Missing server API configuration');
        }
        return '/api';
      },
      fetchFn: retryFetchSpy as unknown as typeof fetch,
    });
    const failedOutcome = await failingCoordinator.ensureReady();
    expect(failedOutcome.ready).toBe(false);
    expect(failedOutcome.status).toBe('unavailable');
    expect(failingCoordinator.getState().status).toBe('unavailable');
    shouldFailBaseUrl = false;
    const recoveredOutcome = await failingCoordinator.retry();
    expect(recoveredOutcome.ready).toBe(true);
    expect(recoveredOutcome.status).toBe('ready');
    expect(failingCoordinator.getState().status).toBe('ready');
    failingCoordinator.destroy();

    // Server normalization & relative path rejection checks
    expect(() => normalizeServerApiBaseUrl('/api')).toThrow(/relative URL/);
    expect(() => normalizeServerApiBaseUrl('ftp://backend.example.com/api')).toThrow(/http or https/);
    expect(() => normalizeServerApiBaseUrl('https://user:pass@api.example.com/api')).toThrow(/credentials/);
    expect(normalizeServerApiBaseUrl('https://kalka-backend.onrender.com/')).toBe(
      'https://kalka-backend.onrender.com/api'
    );
    expect(normalizeServerApiBaseUrl('https://kalka-backend.onrender.com/api/api///')).toBe(
      'https://kalka-backend.onrender.com/api'
    );
  });

  it('verifies netlify.toml monorepo build settings, fixed upstream proxy target, and zero Next.js /api route conflicts', () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const netlifyTomlPath = path.join(repoRoot, 'netlify.toml');
    const vercelJsonPath = path.join(repoRoot, 'frontend', 'vercel.json');
    const appApiDir = path.join(repoRoot, 'frontend', 'app', 'api');

    expect(fs.existsSync(netlifyTomlPath)).toBe(true);
    expect(fs.existsSync(vercelJsonPath)).toBe(true);
    expect(fs.existsSync(appApiDir)).toBe(false);

    const rawToml = fs.readFileSync(netlifyTomlPath, 'utf8');
    const nonCommentLines = rawToml
      .split(/\r?\n/)
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    expect(nonCommentLines).toMatch(/base\s*=\s*"frontend"/);
    expect(nonCommentLines).toMatch(/command\s*=\s*"npm run build"/);
    expect(nonCommentLines).toMatch(/publish\s*=\s*"\.next"/);
    expect(nonCommentLines).toMatch(/ignore\s*=\s*'test "\$CONTEXT" != "production"'/);
    expect(nonCommentLines).toMatch(/NODE_VERSION\s*=\s*"22"/);
    expect(nonCommentLines).toMatch(/from\s*=\s*"\/api\/\*"/);
    expect(nonCommentLines).toMatch(/to\s*=\s*"https:\/\/kalka-backend\.onrender\.com\/api\/:splat"/);
    expect(nonCommentLines).toMatch(/status\s*=\s*200/);
    expect(nonCommentLines).toMatch(/force\s*=\s*true/);
    expect(nonCommentLines).not.toMatch(/\/index\.html/);
  });

  it('[Local Node Proxy Simulation] preserves all 12 proxy contract scenarios over loopback HTTP', async () => {
    const harness = await startLocalProxyHarness();
    try {
      const requestOverHttp = (reqPath: string, init?: { method?: string; headers?: Record<string, string>; body?: Buffer | string }) =>
        new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
          const parsed = new URL(`${harness.proxyBaseUrl}${reqPath}`);
          const req = http.request(
            {
              hostname: parsed.hostname,
              port: parsed.port,
              path: `${parsed.pathname}${parsed.search}`,
              method: init?.method || 'GET',
              headers: init?.headers || {},
            },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (c: Buffer) => chunks.push(c));
              res.on('end', () => {
                resolve({
                  status: res.statusCode || 0,
                  headers: res.headers,
                  body: Buffer.concat(chunks),
                });
              });
            }
          );
          req.on('error', reject);
          if (init?.body) {
            req.write(init.body);
          }
          req.end();
        });

      // 1. Health GET
      const health = await requestOverHttp('/api/health');
      expect(health.status).toBe(200);
      expect(JSON.parse(health.body.toString('utf8')).data.ready).toBe(true);

      // 2. Public CMS GET with query strings
      const cms = await requestOverHttp('/api/news?page=2&limit=5');
      expect(cms.status).toBe(200);
      expect(JSON.parse(cms.body.toString('utf8')).meta.page).toBe(2);

      // 3. Contact POST with method & body preserved
      const contact = await requestOverHttp('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://kalka-staging.netlify.app' },
        body: JSON.stringify({ fullName: 'Neha Rao', email: 'neha@example.com' }),
      });
      expect(contact.status).toBe(201);
      expect(JSON.parse(contact.body.toString('utf8')).data.echoBody).toContain('Neha Rao');

      // 4. OAuth initiation 302 + Location + multiple Set-Cookie
      const oauthInit = await requestOverHttp('/api/auth/google');
      expect(oauthInit.status).toBe(302);
      expect(oauthInit.headers.location).toContain('accounts.google.com');
      expect(Array.isArray(oauthInit.headers['set-cookie'])).toBe(true);
      expect(oauthInit.headers['set-cookie']).toHaveLength(2);

      // 5. OAuth callback query string + Cookie forwarding + multiple Set-Cookie
      const oauthCb = await requestOverHttp('/api/auth/google/callback?code=c1&state=s1', {
        headers: { Cookie: 'kalka.oauth_nonce=nonce123' },
      });
      expect(oauthCb.status).toBe(302);
      expect(oauthCb.headers.location).toBe('https://kalka-staging.netlify.app/admin');
      expect(Array.isArray(oauthCb.headers['set-cookie'])).toBe(true);
      expect(oauthCb.headers['set-cookie']?.some((c) => c.includes('sid_authenticated'))).toBe(true);

      // 6 & 8. Authenticated API vs 401
      const unauth = await requestOverHttp('/api/auth/me');
      expect(unauth.status).toBe(401);
      expect(unauth.headers['cache-control']).toBe('private, no-store');

      const authOk = await requestOverHttp('/api/auth/me', {
        headers: { Cookie: 'kalka.sid=sid_authenticated' },
      });
      expect(authOk.status).toBe(200);
      expect(authOk.headers['cache-control']).toBe('private, no-store');

      // 7. Logout cookie clearing
      const logout = await requestOverHttp('/api/auth/logout', { method: 'POST' });
      expect(logout.status).toBe(200);
      expect(String(logout.headers['set-cookie'])).toContain('Expires=Thu, 01 Jan 1970');

      // 9. HTTP 429 rate-limit response
      const rateLimit = await requestOverHttp('/api/rate-limited');
      expect(rateLimit.status).toBe(429);
      expect(rateLimit.headers['retry-after']).toBe('60');

      // 10. HTTP 503 readiness vs provider-disabled
      const disabled503 = await requestOverHttp('/api/provider-disabled');
      expect(disabled503.status).toBe(503);
      expect(JSON.parse(disabled503.body.toString('utf8')).error.code).toBe('RESUME_STORAGE_UNAVAILABLE');
      const cold503 = await requestOverHttp('/api/cold-start');
      expect(cold503.status).toBe(503);
      expect(JSON.parse(cold503.body.toString('utf8')).error.code).toBe('DATABASE_UNAVAILABLE');

      // 11. Binary PDF download headers
      const pdf = await requestOverHttp('/api/admin/career-applications/app-1/resume');
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      expect(pdf.headers['content-disposition']).toBe('attachment; filename="KALKA-APP-1-resume.pdf"');
      expect(pdf.headers['x-content-type-options']).toBe('nosniff');
      expect(pdf.headers['cache-control']).toBe('private, no-store');
      expect(pdf.body.toString('ascii')).toContain('%PDF-1.4');

      // 12. Multipart request forwarding
      const boundary = '----KalkaPhase4Boundary';
      const multipartBody = `--${boundary}\r\nContent-Disposition: form-data; name="fullName"\r\n\r\nTest Candidate\r\n--${boundary}--\r\n`;
      const multipartRes = await requestOverHttp('/api/careers/pr-lead/apply', {
        method: 'POST',
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body: multipartBody,
      });
      expect(multipartRes.status).toBe(503);
      const multipartJson = JSON.parse(multipartRes.body.toString('utf8'));
      expect(multipartJson.echoedBytes).toBe(Buffer.byteLength(multipartBody));
      expect(multipartJson.echoedContentType).toContain(boundary);
    } finally {
      await harness.close();
    }
  });
});
