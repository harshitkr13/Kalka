import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  classifyApiFailure,
  createBackendAvailabilityCoordinator,
  backendAvailabilityCoordinator,
  DEFAULT_MUTATION_TIMEOUT_MS,
  DEFAULT_PROBE_TIMEOUT_MS,
  DEFAULT_TOTAL_WINDOW_MS,
  fetchJsonWithBoundedTimeout,
} from '@/lib/availability/backendAvailability';
import { apiClient, fetchSystemHealth } from '@/lib/api';
import { fetchCurrentUserSession } from '@/lib/auth';
import { BackendAvailabilityProvider } from '@/contexts/BackendAvailabilityContext';
import {
  CmsUnavailableState,
  __resetCmsAutoRefreshStateForTests,
} from '@/components/ui/CmsUnavailableState';
import { ContactFormSection } from '@/app/contact/ContactFormSection';
import { AdminAuthProvider, useAdminAuth } from '@/contexts/AdminAuthContext';
import AdminLoginPage from '@/app/admin/login/page';

const mockRouterRefresh = vi.fn();
const mockRouterReplace = vi.fn();
let mockPathname = '/news';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: mockRouterRefresh,
    replace: mockRouterReplace,
    push: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/contexts/SiteSettingsContext', () => ({
  useSiteSettings: () => null,
}));

vi.mock('@/lib/analytics', () => ({
  trackWhatsAppClick: vi.fn(),
  trackEmailClick: vi.fn(),
  trackContactFormStart: vi.fn(),
  trackContactFormSubmit: vi.fn(),
}));

function makeJsonResponse(status: number, body: unknown, contentType = 'application/json') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': contentType },
  });
}

function makeReadyHealthResponse() {
  return makeJsonResponse(200, {
    success: true,
    data: {
      ready: true,
      readiness: 'ready',
      status: 'healthy',
      timestamp: '2026-11-29T00:00:00.000Z',
      uptime: 42,
      environment: 'production',
      database: 'connected',
    },
  });
}

describe('Backend Availability Coordinator & Response Classifier', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/news';
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    backendAvailabilityCoordinator.destroy();
  });

  it('succeeds immediately on initial ready response with zero extra probes', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(makeReadyHealthResponse());
    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const result = await coordinator.ensureReady();
    expect(result.ready).toBe(true);
    expect(coordinator.getState().status).toBe('ready');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Calling again after ready does not poll further
    const second = await coordinator.ensureReady();
    expect(second.ready).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    coordinator.destroy();
  });

  it('recovers from 503, 200 HTML Render startup pages, malformed JSON, and network failures', async () => {
    vi.useFakeTimers();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(503, {
          success: false,
          data: { ready: false, status: 'unavailable' },
          error: { code: 'DATABASE_UNAVAILABLE', message: 'Starting up' },
        })
      )
      .mockResolvedValueOnce(
        new Response('<!DOCTYPE html><html><body>Render Service Starting...</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      )
      .mockResolvedValueOnce(
        new Response('{bad-json', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(makeReadyHealthResponse());

    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const promise = coordinator.ensureReady();
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.ready).toBe(true);
    expect(coordinator.getState().status).toBe('ready');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    coordinator.destroy();
  });

  it('enforces per-probe timeout and overall bounded 90s startup window without polling afterward', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    });

    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const promise = coordinator.ensureReady();
    await vi.advanceTimersByTimeAsync(DEFAULT_TOTAL_WINDOW_MS + 5000);
    const result = await promise;

    expect(result.ready).toBe(false);
    expect(result.status).toBe('timed_out');
    expect(coordinator.getState().status).toBe('timed_out');

    const callCountAtTimeout = fetchMock.mock.calls.length;
    expect(callCountAtTimeout).toBeGreaterThanOrEqual(4);

    // Zero polling after timed_out
    await vi.advanceTimersByTimeAsync(30000);
    expect(fetchMock.mock.calls.length).toBe(callCountAtTimeout);
    coordinator.destroy();
  });

  it('deduplicates concurrent subscribers in single-flight mode and cleans up on cancel/unmount', async () => {
    vi.useFakeTimers();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(503, { success: false }))
      .mockResolvedValueOnce(makeReadyHealthResponse());

    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const p1 = coordinator.ensureReady();
    const p2 = coordinator.ensureReady();
    const p3 = coordinator.ensureReady();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    coordinator.cancel();

    const results = await Promise.all([p1, p2, p3]);
    expect(results.every((r) => !r.ready)).toBe(true);
    expect(coordinator.getState().status).toBe('unavailable');

    // Retry recovers cleanly
    const retryPromise = coordinator.retry();
    await vi.runAllTimersAsync();
    const retryRes = await retryPromise;
    expect(retryRes.ready).toBe(true);
    expect(coordinator.getState().status).toBe('ready');

    // Unsubscribe cleanup when 0 listeners remain aborts active checking loop
    coordinator.destroy();
  });

  it('aborts active polling when last subscriber unmounts and ignores stale responses', async () => {
    vi.useFakeTimers();

    let resolveStale!: (value: Response) => void;
    const stalePromise = new Promise<Response>((resolve) => {
      resolveStale = resolve;
    });

    const fetchMock = vi.fn().mockReturnValueOnce(stalePromise);
    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const unsubscribe = coordinator.subscribe(() => {});
    const checkPromise = coordinator.ensureReady();
    expect(coordinator.getState().status).toBe('checking');

    // Last subscriber unmounts -> aborts polling sequence
    unsubscribe();
    expect(coordinator.getState().status).toBe('unavailable');

    // Stale probe finally resolves -> must NOT flip cancelled state to ready
    resolveStale(makeReadyHealthResponse());
    await checkPromise;
    expect(coordinator.getState().status).toBe('unavailable');
    coordinator.destroy();
  });

  it('handles offline browser state without issuing wasteful health probes', async () => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    const fetchMock = vi.fn();
    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const result = await coordinator.ensureReady();
    expect(result.ready).toBe(false);
    expect(result.status).toBe('unavailable');
    expect(coordinator.getState().isOffline).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    coordinator.destroy();
  });

  it('strictly separates provider-disabled 503 and 401/403 auth errors from backend availability failures', async () => {
    expect(
      classifyApiFailure({ status: 503, errorCode: 'MEDIA_STORAGE_DISABLED', contentType: 'application/json' })
    ).toBe('provider_disabled');
    expect(
      classifyApiFailure({ status: 503, errorCode: 'MEDIA_PERMANENT_DELETE_DISABLED', contentType: 'application/json' })
    ).toBe('provider_disabled');
    expect(
      classifyApiFailure({ status: 503, errorCode: 'RESUME_STORAGE_UNAVAILABLE', contentType: 'application/json' })
    ).toBe('provider_disabled');
    expect(classifyApiFailure({ status: 401, errorCode: 'UNAUTHORIZED' })).toBe('auth');
    expect(classifyApiFailure({ status: 403, errorCode: 'FORBIDDEN' })).toBe('auth');
    expect(classifyApiFailure({ status: 200, contentType: 'text/html' })).toBe('availability');
    expect(classifyApiFailure({ status: 503, errorCode: 'DATABASE_UNAVAILABLE' })).toBe('availability');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      makeJsonResponse(503, {
        success: false,
        error: { code: 'MEDIA_STORAGE_DISABLED', message: 'Cloudinary disabled' },
      })
    );

    const apiRes = await apiClient('/admin/media-assets/upload', { method: 'POST', body: '{}' });
    expect(apiRes.success).toBe(false);
    expect(apiRes.isProviderDisabled).toBe(true);
    expect(apiRes.isAvailabilityError).toBe(false);
    expect(backendAvailabilityCoordinator.getState().status).not.toBe('unavailable');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects HTML 200 page in fetchSystemHealth and distinguishes 401 vs 503 in fetchCurrentUserSession', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('<html><body>Render waking up</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      )
      .mockResolvedValueOnce(makeJsonResponse(503, { success: false, error: { code: 'DATABASE_UNAVAILABLE' } }))
      .mockResolvedValueOnce(makeJsonResponse(401, { success: false, error: { code: 'UNAUTHORIZED' } }));

    const health = await fetchSystemHealth();
    expect(health).toBeNull();
    expect(backendAvailabilityCoordinator.getState().status).toBe('unavailable');

    const sessionUnavailable = await fetchCurrentUserSession();
    expect(sessionUnavailable.status).toBe('unavailable');

    const sessionUnauth = await fetchCurrentUserSession();
    expect(sessionUnauth.status).toBe('unauthenticated');
  });
});

describe('Phase 3 Resilient UI Components & Flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/news';
    __resetCmsAutoRefreshStateForTests();
    backendAvailabilityCoordinator.destroy();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    backendAvailabilityCoordinator.destroy();
  });

  it('CmsUnavailableState displays branded startup banner and triggers router.refresh on manual Retry', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(makeReadyHealthResponse());

    render(
      <BackendAvailabilityProvider>
        <CmsUnavailableState
          title="Newsroom Temporarily Unavailable"
          autoRecover={false}
          backHref="/"
          backLabel="Return Home"
        />
      </BackendAvailabilityProvider>
    );

    expect(screen.getByText('Connecting to our services')).toBeInTheDocument();
    expect(
      screen.getByText(/Our server is starting or temporarily unavailable/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Retry Loading/i }));

    await waitFor(() => {
      expect(mockRouterRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it('ContactFormSection preserves entered inputs on unknown POST timeout without automatic replay and blocks duplicate submits', async () => {
    let rejectPost!: (err: unknown) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/contact')) {
        return new Promise((_resolve, reject) => {
          rejectPost = reject;
        });
      }
      return Promise.resolve(makeReadyHealthResponse());
    });

    render(
      <BackendAvailabilityProvider>
        <ContactFormSection />
      </BackendAvailabilityProvider>
    );

    fireEvent.change(screen.getByLabelText(/Full Name \*/i), {
      target: { value: 'Arjun Verma' },
    });
    fireEvent.change(screen.getByLabelText(/Corporate Email \*/i), {
      target: { value: 'arjun@verma.co' },
    });
    fireEvent.change(screen.getByLabelText(/Organization \/ Enterprise \*/i), {
      target: { value: 'Verma Holdings' },
    });
    fireEvent.change(screen.getByLabelText(/Direct Phone \*/i), {
      target: { value: '+91 98111 00001' },
    });
    fireEvent.change(screen.getByLabelText(/Brief \/ Communication Objectives \*/i), {
      target: { value: 'Crisis readiness advisory briefing.' },
    });

    const submitButton = screen.getByRole('button', {
      name: /Transmit Strategic Consultation Request/i,
    });
    fireEvent.click(submitButton);
    // Immediate second click while in-flight must NOT send duplicate POST
    fireEvent.click(submitButton);

    const contactCalls = fetchSpy.mock.calls.filter(([u]) => String(u).endsWith('/contact'));
    expect(contactCalls).toHaveLength(1);

    await act(async () => {
      rejectPost(new TypeError('network reset'));
    });

    await waitFor(() => {
      expect(
        screen.getByText(/Delivery Status Unconfirmed — Form Details Preserved/i)
      ).toBeInTheDocument();
    });

    // All user inputs remain preserved and NO automatic POST replay happened
    expect((screen.getByLabelText(/Full Name \*/i) as HTMLInputElement).value).toBe('Arjun Verma');
    expect((screen.getByLabelText(/Corporate Email \*/i) as HTMLInputElement).value).toBe('arjun@verma.co');
    expect(fetchSpy.mock.calls.filter(([u]) => String(u).endsWith('/contact'))).toHaveLength(1);
  });

  it('AdminAuthContext distinguishes 503 unavailability from 401 and avoids premature /admin/login redirect', async () => {
    mockPathname = '/admin';

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(makeJsonResponse(503, { success: false, error: { code: 'DATABASE_UNAVAILABLE' } }));
      }
      return Promise.resolve(makeJsonResponse(503, { success: false }));
    });

    function ProbeConsumer() {
      const { authStatus, user } = useAdminAuth();
      return (
        <div>
          <span data-testid="auth-status">{authStatus}</span>
          <span data-testid="auth-user">{user ? user.email : 'none'}</span>
        </div>
      );
    }

    render(
      <BackendAvailabilityProvider>
        <AdminAuthProvider>
          <ProbeConsumer />
        </AdminAuthProvider>
      </BackendAvailabilityProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unavailable');
    });

    await act(async () => {
      backendAvailabilityCoordinator.cancel();
    });

    expect(screen.getByTestId('auth-user')).toHaveTextContent('none');
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it('AdminLoginPage gates OAuth redirect through single readiness check and suppresses double redirects', async () => {
    mockPathname = '/admin/login';

    let resolveHealth!: (res: Response) => void;
    const assignMock = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign: assignMock },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(makeJsonResponse(401, { success: false, error: { code: 'UNAUTHORIZED' } }));
      }
      return new Promise<Response>((resolve) => {
        resolveHealth = resolve;
      });
    });

    render(
      <BackendAvailabilityProvider>
        <AdminAuthProvider>
          <AdminLoginPage />
        </AdminAuthProvider>
      </BackendAvailabilityProvider>
    );

    const loginBtn = await screen.findByRole('button', { name: /Authenticate with Google/i });
    fireEvent.click(loginBtn);
    fireEvent.click(loginBtn);

    await act(async () => {
      resolveHealth(makeReadyHealthResponse());
    });

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledTimes(1);
    });
    expect(assignMock.mock.calls[0][0]).toContain('/auth/google');
  });

  it('aborts stalled response body after 200 headers within shared deadline and rejects oversized payloads', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const stalledStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"success":true'));
          init?.signal?.addEventListener('abort', () => {
            try {
              controller.error(new DOMException('Aborted', 'AbortError'));
            } catch {
              // Ignore closed controller
            }
          });
        },
      });
      return Promise.resolve(
        new Response(stalledStream, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })
      );
    });

    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as typeof fetch);
    const reqPromise = fetchJsonWithBoundedTimeout(
      'http://localhost:5000/api/admin/dashboard',
      { method: 'GET' },
      DEFAULT_PROBE_TIMEOUT_MS
    );

    await vi.advanceTimersByTimeAsync(DEFAULT_PROBE_TIMEOUT_MS + 50);
    const outcome = await reqPromise;

    expect(outcome.timedOut).toBe(true);
    expect(outcome.status).toBeUndefined();
    spy.mockRestore();

    const oversizedRes = await fetchJsonWithBoundedTimeout(
      'http://localhost:5000/api/health',
      { method: 'GET' },
      DEFAULT_PROBE_TIMEOUT_MS,
      1024,
      vi.fn().mockResolvedValueOnce(
        new Response('x'.repeat(2048), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': '2048',
          },
        })
      ) as unknown as typeof fetch
    );
    expect(oversizedRes.parsed?.isOversized).toBe(true);
    expect(oversizedRes.parsed?.isJson).toBe(false);
    expect(classifyApiFailure({ status: 503, errorCode: 'SERVICE_BUSY', contentType: 'application/json' })).toBe(
      'rate_limit'
    );
    expect(DEFAULT_MUTATION_TIMEOUT_MS).toBe(15000);
    vi.useRealTimers();
  });

  it('keeps shared recovery running when one subscriber unmounts and only stops when last unmounts', async () => {
    vi.useFakeTimers();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(503, { success: false }))
      .mockResolvedValueOnce(makeReadyHealthResponse());

    const coordinator = createBackendAvailabilityCoordinator({
      fetchFn: fetchMock as unknown as typeof fetch,
      getBaseUrl: () => 'http://localhost:5000/api',
    });

    const unsub1 = coordinator.subscribe(() => {});
    const unsub2 = coordinator.subscribe(() => {});
    const p = coordinator.ensureReady();

    // Unmounting first consumer must NOT cancel active recovery needed by consumer #2
    unsub1();
    expect(coordinator.getState().status).toBe('checking');

    await vi.runAllTimersAsync();
    const res = await p;
    expect(res.ready).toBe(true);
    unsub2();
    coordinator.destroy();
    vi.useRealTimers();
  });

  it('CmsUnavailableState refreshes once when first probe succeeds (attemptCount === 1) without looping on persistent outage', async () => {
    mockPathname = '/news';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(makeReadyHealthResponse());

    const { unmount } = render(
      <BackendAvailabilityProvider>
        <CmsUnavailableState title="News Unavailable" autoRecover />
      </BackendAvailabilityProvider>
    );

    await waitFor(() => {
      expect(mockRouterRefresh).toHaveBeenCalledTimes(1);
    });
    unmount();

    // Remounting the same route within cooldown when endpoint still returned unavailable
    // must NOT trigger an infinite reload loop
    render(
      <BackendAvailabilityProvider>
        <CmsUnavailableState title="News Unavailable" autoRecover />
      </BackendAvailabilityProvider>
    );
    await act(async () => {});
    expect(mockRouterRefresh).toHaveBeenCalledTimes(1);
  });

  it('ContactFormSection never dispatches POST /contact if unmounted or cancelled while waiting for readiness', async () => {
    let resolveHealth!: (res: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Promise<Response>((resolve) => {
          resolveHealth = resolve;
        });
      }
      return Promise.resolve(makeJsonResponse(201, { success: true, data: { reference: 'KCO-1', status: 'NEW' } }));
    });

    act(() => {
      backendAvailabilityCoordinator.markUnavailable('Starting');
    });

    const { unmount } = render(
      <BackendAvailabilityProvider>
        <ContactFormSection />
      </BackendAvailabilityProvider>
    );

    fireEvent.change(screen.getByLabelText(/Full Name \*/i), { target: { value: 'Meera Kapoor' } });
    fireEvent.change(screen.getByLabelText(/Corporate Email \*/i), { target: { value: 'meera@kapoor.in' } });
    fireEvent.change(screen.getByLabelText(/Organization \/ Enterprise \*/i), { target: { value: 'Kapoor Law' } });
    fireEvent.change(screen.getByLabelText(/Direct Phone \*/i), { target: { value: '+91 98111 44556' } });
    fireEvent.change(screen.getByLabelText(/Brief \/ Communication Objectives \*/i), { target: { value: 'Counsel request.' } });

    fireEvent.click(screen.getByRole('button', { name: /Transmit Strategic Consultation Request/i }));

    // Unmount before /health finishes resolving -> no ghost POST /contact allowed!
    unmount();
    await act(async () => {
      resolveHealth(makeReadyHealthResponse());
    });

    expect(fetchSpy.mock.calls.filter(([u]) => String(u).endsWith('/contact'))).toHaveLength(0);
  });

  it('AdminAuthContext unconditionally revalidates session on mid-session recovery and revokes unauthorized user', async () => {
    mockPathname = '/admin';
    let backendOutage = false;
    let meRevokedWith401 = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (backendOutage) {
        return Promise.resolve(makeJsonResponse(503, { success: false, error: { code: 'DATABASE_UNAVAILABLE' } }));
      }
      if (url.endsWith('/auth/me')) {
        if (meRevokedWith401) {
          return Promise.resolve(makeJsonResponse(401, { success: false, error: { code: 'UNAUTHORIZED' } }));
        }
        return Promise.resolve(
          makeJsonResponse(200, {
            success: true,
            data: { id: 'u1', email: 'admin@kalka.co', name: 'Admin', role: 'SUPER_ADMIN', permissions: [] },
          })
        );
      }
      return Promise.resolve(makeReadyHealthResponse());
    });

    function Probe() {
      const { authStatus, user } = useAdminAuth();
      return <div data-testid="probe">{`${authStatus}:${user?.email || 'none'}`}</div>;
    }

    render(
      <BackendAvailabilityProvider>
        <AdminAuthProvider>
          <Probe />
        </AdminAuthProvider>
      </BackendAvailabilityProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveTextContent('authenticated:admin@kalka.co');
    });

    // Simulate mid-session backend outage followed by session revocation
    backendOutage = true;
    await act(async () => {
      await apiClient('/admin/dashboard');
    });
    expect(backendAvailabilityCoordinator.getState().status).toBe('unavailable');

    backendOutage = false;
    meRevokedWith401 = true;

    await act(async () => {
      await backendAvailabilityCoordinator.ensureReady();
    });

    await waitFor(() => {
      expect(screen.getByTestId('probe')).toHaveTextContent('unauthenticated:none');
    });
    expect(mockRouterReplace).toHaveBeenCalledWith('/admin/login');
  });

  it('CmsUnavailableState does not re-trigger auto-refresh beyond cooldown under persistent 503 until genuine new recovery', async () => {
    mockPathname = '/news';
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(makeReadyHealthResponse()));

    const dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

    const view1 = render(
      <BackendAvailabilityProvider>
        <CmsUnavailableState title="News Unavailable" autoRecover />
      </BackendAvailabilityProvider>
    );

    await waitFor(() => {
      expect(mockRouterRefresh).toHaveBeenCalledTimes(1);
    });
    view1.unmount();

    // Advance virtual clock well past 10s while /api/health remains at the exact same ready episode
    dateNowSpy.mockReturnValue(1_120_000);

    const view2 = render(
      <BackendAvailabilityProvider>
        <CmsUnavailableState title="News Unavailable" autoRecover />
      </BackendAvailabilityProvider>
    );
    await act(async () => {
      await Promise.resolve();
    });
    // Still strictly 1 refresh because no new outage -> recovery episode or manual Retry occurred
    expect(mockRouterRefresh).toHaveBeenCalledTimes(1);
    view2.unmount();

    // Simulate a genuine new outage followed by a new recovery -> permits 1 bounded refresh for the new episode
    await act(async () => {
      backendAvailabilityCoordinator.markUnavailable('Temporary reset');
      await backendAvailabilityCoordinator.ensureReady();
    });

    const view3 = render(
      <BackendAvailabilityProvider>
        <CmsUnavailableState title="News Unavailable" autoRecover />
      </BackendAvailabilityProvider>
    );
    await waitFor(() => {
      expect(mockRouterRefresh).toHaveBeenCalledTimes(2);
    });
    view3.unmount();
  });

  it('cancels background recovery when navigating away from CmsUnavailableState even while RootLayout provider remains subscribed, and tolerates StrictMode', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(makeJsonResponse(503, { success: false, error: { code: 'DATABASE_UNAVAILABLE' } }))
      );

    // Simulate React.StrictMode double-effect on initial mount while RootLayout BackendAvailabilityProvider stays mounted
    const { rerender } = render(
      <React.StrictMode>
        <BackendAvailabilityProvider>
          <CmsUnavailableState title="News Unavailable" autoRecover />
        </BackendAvailabilityProvider>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(backendAvailabilityCoordinator.getState().status).toBe('checking');

    // User navigates to a healthy static page where CmsUnavailableState is unmounted while Provider remains mounted
    rerender(
      <React.StrictMode>
        <BackendAvailabilityProvider>
          <div>Static About Page</div>
        </BackendAvailabilityProvider>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(backendAvailabilityCoordinator.getState().status).toBe('unavailable');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
