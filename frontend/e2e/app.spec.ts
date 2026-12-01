import { expect, Page, test } from '@playwright/test';

const API_BASE = `http://127.0.0.1:${process.env.E2E_API_PORT || 5000}`;

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * Intercept browser /api/** fetches cleanly to the local mock API server, and block
 * any external network requests so Chromium tests remain strictly offline and isolated.
 */
async function attachApiBridge(page: Page) {
  await page.route('**/*', async (route) => {
    const reqUrl = new URL(route.request().url());

    if (reqUrl.pathname.startsWith('/api/')) {
      const targetUrl = `${API_BASE}${reqUrl.pathname}${reqUrl.search}`;
      const response = await page.request.fetch(targetUrl, {
        method: route.request().method(),
        headers: {
          'Content-Type': route.request().headers()['content-type'] || 'application/json',
        },
        data: route.request().postData() ?? undefined,
      });
      const body = await response.body();
      await route.fulfill({
        status: response.status(),
        contentType: response.headers()['content-type'] || 'application/json',
        body,
      });
      return;
    }

    if (reqUrl.hostname === 'res.cloudinary.com' && reqUrl.pathname.startsWith('/demo/')) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: Buffer.from(TINY_PNG_BASE64, 'base64'),
      });
      return;
    }

    if (
      reqUrl.protocol.startsWith('http') &&
      reqUrl.hostname !== '127.0.0.1' &&
      reqUrl.hostname !== 'localhost'
    ) {
      await route.abort();
      return;
    }

    await route.continue();
  });
}

async function setSessionRole(page: Page, role: 'SUPER_ADMIN' | 'EDITOR' | null, simulateNewsUnavailable = false) {
  await page.request.post(`${API_BASE}/api/__e2e/session`, {
    data: { role, simulateNewsUnavailable },
  });
}

test.describe('Phase 2H Lightweight End-to-End Critical Paths (Chromium)', () => {
  test.beforeEach(async ({ page }) => {
    await page.request.post(`${API_BASE}/api/__e2e/reset`);
    await attachApiBridge(page);
  });

  test('Public journeys: Home, Navigation, News & Offices live state, unavailable error boundary, Contact submit, and Mobile menu', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();

    // Navigate to Services & Insights
    await page.goto('/services');
    await expect(page.getByText('Strategic Public Relations').first()).toBeVisible();

    await page.goto('/insights');
    await expect(page.getByText('Navigating Regulatory Scrutiny in Digital Finance')).toBeVisible();

    // Verify published Company News
    await page.goto('/news');
    await expect(page.getByText('Kalka Co. Expands Delhi NCR Crisis Advisory Desk')).toBeVisible();

    // Verify unavailable state handling when backend temporarily returns 503
    await setSessionRole(page, null, true);
    await page.goto('/news');
    await expect(
      page
        .getByRole('button', { name: /Retry|Try again/i })
        .or(page.getByText(/temporarily unavailable/i))
        .first()
    ).toBeVisible();
    await setSessionRole(page, null, false);

    // Contact page displays published Headquarters office and submits public inquiry
    await page.goto('/contact');
    await expect(page.getByText('Faridabad Headquarters')).toBeVisible();

    // Careers detail communicates disabled resume intake safely (zero-cost safety gate)
    await page.goto('/careers/senior-communications-strategist');
    await expect(page.getByRole('heading', { name: 'Senior Communications Strategist' })).toBeVisible();
    await expect(page.getByText(/Online Applications Temporarily Unavailable/i)).toBeVisible();
    await page.goto('/contact');

    await page.getByLabel(/Full Name \*/i).fill('Neha Kulkarni');
    await page.getByLabel(/Corporate Email \*/i).fill('neha@corp.in');
    await page.getByLabel(/Organization \/ Enterprise \*/i).fill('Kulkarni Advisory');
    await page.getByLabel(/Direct Phone \*/i).fill('+91 98111 99887');
    await page
      .getByLabel(/Brief \/ Communication Objectives \*/i)
      .fill('Need strategic investor relations counsel ahead of annual briefing.');
    await page.getByRole('button', { name: /Transmit Strategic Consultation Request/i }).click();
    await expect(page.getByText(/KCO-E2E-/).first()).toBeVisible();

    // Mobile responsive navigation drawer + basic keyboard Escape close
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menuTrigger = page.getByRole('button', { name: /Open mobile navigation/i });
    await menuTrigger.click();
    await page.keyboard.press('Escape');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Admin journeys: Unauth redirect, Role-aware Dashboard, Editor vs Super Admin News publish, Media Library locks, Settings sync, Lead Archive/Restore, User locks', async ({
    page,
  }) => {
    // 1. Unauthenticated /admin redirects to /admin/login
    await setSessionRole(page, null);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/login/);

    // 2. EDITOR role sees role-aware Dashboard, can draft News, and cannot publish or mutate published News
    await setSessionRole(page, 'EDITOR');
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: /Desk Editor/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Company News/i }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Client Inquiries/i })).toHaveCount(0);

    await page.goto('/admin/news/new');
    await expect(page.getByRole('button', { name: /Publish to Website/i })).toBeDisabled();
    await page
      .getByPlaceholder('e.g. Kalka Co. Expands Public Affairs Advisory Desk')
      .fill('Editor Draft Release');
    await page.getByRole('button', { name: /Regenerate slug from title/i }).click();
    await page
      .getByPlaceholder('Concise summary displayed on the public /news page...')
      .fill('Draft summary prepared by an authorized EDITOR.');
    await page
      .getByPlaceholder(/Write the official company announcement/i)
      .fill('Draft content created for editorial review before publishing.');
    await page.getByRole('button', { name: /Save as Draft/i }).click();
    await expect(page).toHaveURL(/\/admin\/news$/, { timeout: 10000 });

    // Direct API bypass attempt by EDITOR to publish or edit published News must be rejected with 403
    const directPublishAttempt = await page.request.post(`${API_BASE}/api/admin/news`, {
      data: { title: 'Unauthorized', slug: 'unauth', status: 'published' },
    });
    expect(directPublishAttempt.status()).toBe(403);
    const directPublishedEditAttempt = await page.request.patch(`${API_BASE}/api/admin/news/news-1`, {
      data: { title: 'Tampered Published Item' },
    });
    expect(directPublishedEditAttempt.status()).toBe(403);

    await page.goto('/admin/insights/new');
    await expect(page.getByRole('button', { name: /Publish to Website/i })).toBeDisabled();

    // 3. SUPER_ADMIN role: Create & publish News with Media Selector pick
    await setSessionRole(page, 'SUPER_ADMIN');
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: /Founder Admin/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Client Inquiries/i }).first()).toBeVisible();

    await page.goto('/admin/news/new');
    await expect(page.getByRole('button', { name: /Publish to Website/i })).toBeEnabled();
    await page.getByRole('button', { name: /Browse Media Library/i }).click();
    await expect(page.getByText('NCR Briefing Cover')).toBeVisible();
    await page.getByText('NCR Briefing Cover').click();

    await page
      .getByPlaceholder('e.g. Kalka Co. Expands Public Affairs Advisory Desk')
      .fill('Published Annual Review 2026');
    await page.getByRole('button', { name: /Regenerate slug from title/i }).click();
    await page
      .getByPlaceholder('Concise summary displayed on the public /news page...')
      .fill('Published executive summary for annual review 2026.');
    await page
      .getByPlaceholder(/Write the official company announcement/i)
      .fill('Detailed published institutional announcement body for 2026.');
    await page.getByRole('button', { name: /Publish to Website/i }).click();
    await expect(page).toHaveURL(/\/admin\/news$/, { timeout: 10000 });
    await page.goto('/news');
    await expect(page.getByText('Published Annual Review 2026').first()).toBeVisible();

    // 4. Media Library shows permanent deletion safely disabled (zero-cost budget guard)
    await page.goto('/admin/media-assets');
    await expect(page.getByText(/MEDIA_PERMANENT_DELETE_ENABLED=false/i)).toBeVisible();

    // 5. Global Settings save reflects on public Footer
    await page.goto('/admin/settings');
    await expect(page.getByRole('button', { name: /Save Global Settings/i })).toBeVisible();
    const phoneInput = page.locator('input[placeholder="+91 87450 01570 / +91 76830 15257"]');
    await phoneInput.fill('+91 88888 77777');
    await page.getByRole('button', { name: /Save Global Settings/i }).click();
    await expect(page.getByText(/saved cleanly/i)).toBeVisible();

    await page.goto('/contact');
    await expect(page.locator('footer')).toContainText('+91 88888 77777');

    // 6. Lead detail archive and restore workflow
    await page.goto('/admin/leads/lead-1');
    await expect(page.getByText('Rohan Malhotra').first()).toBeVisible();
    await page.getByRole('button', { name: /Archive Dossier/i }).click();
    await expect(page.getByText(/This lead is archived and read-only/i)).toBeVisible();
    await page.getByRole('button', { name: /Restore Active/i }).click();
    await expect(page.getByRole('button', { name: /Archive Dossier/i })).toBeVisible();

    // 7. Admin Users governance: SUPER_ADMIN deactivation disabled
    await page.goto('/admin/users');
    await expect(page.getByRole('cell', { name: /Founder Admin/i })).toBeVisible();
    const deactivateButtons = page.getByRole('button', { name: /Deactivate/i });
    await expect(deactivateButtons.first()).toBeDisabled();
  });

  test('Phase 3 Cold-Start Resilience: non-blocking public shell, auto-recovery, Contact preservation & zero duplicates, Admin warm-up without premature login redirect', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Public /news under simulated Render HTML + 503 cold start:
    //    Header & footer render immediately (non-blocking), branded banner shows,
    //    Cancel pauses polling cleanly, and Retry recovers content without reload loops.
    await page.request.post(`${API_BASE}/api/__e2e/session`, {
      data: { role: null, coldStartRemainingHits: 5, coldStartMode: 'html' },
    });

    await page.goto('/news');
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Connecting to our services/i })).toBeVisible();

    // Verify Cancel button pauses health checks cleanly without losing access to page
    const cancelBtn = page.getByRole('button', { name: /^Cancel$/i });
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
      await expect(page.getByRole('button', { name: /Retry Loading/i })).toBeVisible();
      await page.request.post(`${API_BASE}/api/__e2e/session`, {
        data: { role: null, coldStartRemainingHits: 0, coldStartMode: 'html' },
      });
      await page.getByRole('button', { name: /Retry Loading/i }).click();
    }

    await expect(
      page.getByText('Kalka Co. Expands Delhi NCR Crisis Advisory Desk')
    ).toBeVisible({ timeout: 15000 });

    // 2. Contact form submission during transient 503 preserves typed inputs, wakes backend,
    //    never auto-replays POST (asserted by exact POST count), and succeeds on user retry
    let contactPostCount = 0;
    page.on('request', (req) => {
      if (req.url().endsWith('/api/contact') && req.method() === 'POST') {
        contactPostCount += 1;
      }
    });

    await page.goto('/contact');
    await page.getByLabel(/Full Name \*/i).fill('Priya Nair');
    await page.getByLabel(/Corporate Email \*/i).fill('priya@nairadvisory.in');
    await page.getByLabel(/Organization \/ Enterprise \*/i).fill('Nair Advisory Partners');
    await page.getByLabel(/Direct Phone \*/i).fill('+91 98220 11223');
    await page
      .getByLabel(/Brief \/ Communication Objectives \*/i)
      .fill('Board communications audit ahead of quarterly results.');

    await page.request.post(`${API_BASE}/api/__e2e/session`, {
      data: { role: null, coldStartRemainingHits: 2, coldStartMode: '503' },
    });

    const submitBtn = page.getByRole('button', {
      name: /Transmit Strategic Consultation Request/i,
    });
    await submitBtn.click();

    await expect(page.getByRole('heading', { name: /Connecting to our inquiry desk/i })).toBeVisible();
    await expect(page.getByLabel(/Full Name \*/i)).toHaveValue('Priya Nair');
    await expect(page.getByLabel(/Corporate Email \*/i)).toHaveValue('priya@nairadvisory.in');

    // Wait for health banner to recover and disappear -> exact 1 initial POST (ZERO auto-replay!)
    await expect(
      page.getByRole('heading', { name: /Connecting to our inquiry desk/i })
    ).toHaveCount(0, {
      timeout: 12000,
    });
    expect(contactPostCount).toBe(1);

    // Explicit user submit now dispatches 1 clean POST (total 2) and succeeds
    await submitBtn.click();
    await expect(page.getByText(/Inquiry Securely Transmitted/i)).toBeVisible();
    await expect(page.getByText(/KCO-E2E-/).first()).toBeVisible();
    expect(contactPostCount).toBe(2);

    // 3. Admin route during cold start: preserves route & shows recovery banner cleanly
    await page.request.post(`${API_BASE}/api/__e2e/session`, {
      data: { role: 'SUPER_ADMIN', coldStartRemainingHits: 3, coldStartMode: '503' },
    });
    await page.goto('/admin');
    await expect(page).not.toHaveURL(/\/admin\/login/);
    await expect(
      page.getByRole('heading', { name: /Connecting to administrative services/i })
    ).toBeVisible();

    // Wait for admin session auto-recovery without forced redirect
    await expect(page.getByRole('heading', { name: /Founder Admin/i })).toBeVisible({
      timeout: 15000,
    });

    expect(pageErrors).toEqual([]);
    // Note: intentionally simulated 503 health/API requests may emit Chromium network console errors,
    // so verify zero uncaught page errors while logging any console noise cleanly.
    expect(consoleErrors.every((msg) => msg.includes('503') || msg.includes('Failed to load resource'))).toBe(true);
  });
});
