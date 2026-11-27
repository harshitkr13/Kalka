import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  getPublicNewsState,
  getPublicSettingsState,
  getPublicOfficesState,
} from '../lib/api/publicContent';
import {
  fetchDashboardOverview,
  fetchAdminSettings,
  updateAdminSettings,
  fetchAdminUsers,
  updateAdminUserAccount,
} from '../lib/api/adminOperations';
import {
  fetchAdminLeads,
  fetchLeadAssignees,
  archiveAdminLead,
  updateAdminLeadAssignment,
} from '../lib/api/leads';
import { Footer } from '../components/layout/Footer';
import { OrganizationJsonLd } from '../components/seo/JsonLd';

async function run() {
  const originalFetch = global.fetch;
  const envMap = process.env as Record<string, string | undefined>;
  const prevInternal = envMap.INTERNAL_API_URL;
  envMap.INTERNAL_API_URL = 'http://127.0.0.1:5000/api';

  try {
    const calls: string[] = [];
    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method || 'GET'} ${url}`);

      if (url.includes('/news')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                _id: 'n1',
                title: 'Visible Announcement',
                slug: 'visible-announcement',
                summary: 'Published and already live.',
                content: 'Valid news content.',
                category: 'Company Announcement',
                status: 'published',
                publishedAt: new Date(Date.now() - 3600_000).toISOString(),
                coverImage: '/assets/work/newsroom.webp',
              },
              {
                _id: 'n2',
                title: 'Future Scheduled Leak Guard',
                slug: 'future-scheduled-leak-guard',
                summary: 'Should be rejected by future date guard.',
                content: 'Hidden until tomorrow.',
                category: 'Company Announcement',
                status: 'published',
                publishedAt: new Date(Date.now() + 86400_000).toISOString(),
              },
              {
                _id: 'n3',
                title: 'Draft News Leak Guard',
                slug: 'draft-news-leak-guard',
                summary: 'Draft item should be excluded.',
                content: 'Hidden draft.',
                category: 'Company Announcement',
                status: 'draft',
                publishedAt: new Date(Date.now() - 3600_000).toISOString(),
              },
            ],
            meta: { total: 3, page: 1, limit: 100, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (!url.includes('/admin/') && url.endsWith('/settings')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              siteName: 'Kalka Co. Media Consultancy',
              siteTagline: 'Dynamic Advisory Tagline</script>',
              contactEmail: 'kalkacomediaconsultancy@gmail.com',
              contactPhone: '+91 87450 01570',
              whatsappNumber: '+91 87450 01570',
              businessHours: '09:30 AM – 06:30 PM IST',
              primaryOffice: 'Faridabad, Haryana 121003',
              socialLinks: {
                linkedin: 'https://www.linkedin.com/company/kalka-co',
                twitter: '',
                instagram: 'javascript:alert(1)',
              },
              seoDefaults: {
                title: 'Kalka Co. Custom Title',
                description: 'Custom public SEO description.',
                ogImage: '/assets/social/og-default.jpg',
              },
              isMaintenanceMode: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/offices')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                _id: 'o1',
                name: 'Faridabad HQ',
                city: 'Faridabad',
                state: 'Haryana',
                postalCode: '121003',
                country: 'India',
                address: 'Faridabad, Haryana 121003',
                mapUrl: 'https://maps.app.goo.gl/fo8sk45WeLVydMjv5?g_st=ic',
                isHeadquarters: true,
                displayOrder: 0,
                status: 'published',
              },
              {
                _id: 'o2',
                name: 'Hidden Draft Office',
                city: 'Mumbai',
                country: 'India',
                address: 'Draft Address',
                status: 'draft',
              },
            ],
            meta: { total: 2, page: 1, limit: 100, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/admin/dashboard')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              role: 'HR_MANAGER',
              metrics: { careers: { total: 2, published: 1, unavailable: false } },
              recentUpdates: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/admin/leads/assignees')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ _id: 'u1', name: 'Partner Lead', role: 'LEAD_MANAGER' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/admin/leads/l1/archive')) {
        const bodyObj = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({ success: true, data: { _id: 'l1', isArchived: Boolean(bodyObj.archived) } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/admin/leads?')) {
        return new Response(
          JSON.stringify({ success: true, data: [], meta: { total: 0, page: 1, limit: 15, totalPages: 1 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/admin/users/u-super')) {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'SUPER_ADMIN_MUTATION_DISABLED',
              message: 'Demoting or deactivating SUPER_ADMIN is disabled via API',
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/admin/users')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: url.includes('/users/u1')
              ? { _id: 'u1', name: 'Admin User', email: 'u1@kalka.co', role: 'EDITOR', active: true }
              : [],
            meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ success: false, error: { code: 'FORBIDDEN', message: 'Denied' } }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    // 1. Public News filters future-scheduled and non-published records defensively
    const newsRes = await getPublicNewsState();
    assert.equal(newsRes.status, 'ok');
    assert.equal(newsRes.data.length, 1);
    assert.equal(newsRes.data[0].slug, 'visible-announcement');

    // 2. Public Settings preserves cleared socials & filters unsafe protocols, renders safely in Footer & JSON-LD
    const settingsRes = await getPublicSettingsState();
    assert.equal(settingsRes.status, 'found');
    assert.equal(settingsRes.data.socialLinks.linkedin, 'https://www.linkedin.com/company/kalka-co');
    assert.equal(settingsRes.data.socialLinks.twitter, undefined);
    assert.equal(settingsRes.data.socialLinks.instagram, undefined);

    const footerHtml = renderToStaticMarkup(
      React.createElement(Footer, { settings: settingsRes.data })
    );
    assert.ok(footerHtml.includes('https://www.linkedin.com/company/kalka-co'));
    assert.equal(footerHtml.includes('javascript:alert(1)'), false);
    assert.equal(footerHtml.includes('Twitter'), false);

    // Cleared optional Settings fields must NOT resurrect static defaults when live Settings object is loaded
    const clearedFooterHtml = renderToStaticMarkup(
      React.createElement(Footer, {
        settings: {
          ...settingsRes.data,
          siteDescription: undefined,
          whatsappNumber: undefined,
          businessHours: undefined,
          primaryOffice: undefined,
          socialLinks: {},
        },
      })
    );
    assert.equal(clearedFooterHtml.includes('WhatsApp Desk'), false);
    assert.equal(clearedFooterHtml.includes('Business Hours'), false);
    assert.equal(clearedFooterHtml.includes('View on Google Maps'), false);

    // Backend unavailable (settings: null) cleanly renders approved safe fallbacks
    const unavailableFooterHtml = renderToStaticMarkup(
      React.createElement(Footer, { settings: null })
    );
    assert.ok(unavailableFooterHtml.includes('09:30 AM – 06:30 PM IST'));

    const jsonLdHtml = renderToStaticMarkup(
      React.createElement(OrganizationJsonLd, { settings: settingsRes.data })
    );
    assert.equal(jsonLdHtml.includes('</script><script>'), false);
    assert.ok(jsonLdHtml.includes('\\u003c/script\\u003e'));

    // 3. Public Offices excludes draft records cleanly
    const officesRes = await getPublicOfficesState();
    assert.equal(officesRes.status, 'ok');
    assert.equal(officesRes.data.length, 1);
    assert.equal(officesRes.data[0].name, 'Faridabad HQ');

    // 4. Admin Operations contracts & error handling
    const dashRes = await fetchDashboardOverview();
    assert.equal(dashRes.success, true);
    assert.equal(dashRes.data?.role, 'HR_MANAGER');

    const assigneesRes = await fetchLeadAssignees();
    assert.equal(assigneesRes.success, true);
    assert.equal(assigneesRes.data?.[0].role, 'LEAD_MANAGER');

    await fetchAdminLeads({ archived: 'archived' });
    const archiveRes = await archiveAdminLead('l1', true);
    assert.equal(archiveRes.success, true);
    assert.equal(archiveRes.data?.isArchived, true);
    const restoreRes = await archiveAdminLead('l1', false);
    assert.equal(restoreRes.success, true);
    assert.equal(restoreRes.data?.isArchived, false);

    const forbiddenSettings = await updateAdminSettings({
      siteName: 'Blocked',
      expectedUpdatedAt: '2026-11-26T10:00:00.000Z',
    });
    assert.equal(forbiddenSettings.success, false);

    await fetchAdminUsers({ role: 'EDITOR' });
    const superBlockedRes = await updateAdminUserAccount('u-super', { active: false });
    assert.equal(superBlockedRes.success, false);
    const userMutRes = await updateAdminUserAccount('u1', { role: 'CONTENT_MANAGER' });
    assert.equal(userMutRes.success, true);

    await fetchAdminSettings();
    await updateAdminLeadAssignment('l1', null);
    assert.ok(calls.some((c) => c.includes('/admin/dashboard')));
  } finally {
    global.fetch = originalFetch;
    if (prevInternal !== undefined) envMap.INTERNAL_API_URL = prevInternal;
    else delete envMap.INTERNAL_API_URL;
  }

  console.log('ALL PHASE 2G ADMIN OPERATIONS CONTRACT VERIFICATIONS PASSED.');
}

run().catch((err) => {
  console.error('PHASE 2G ADMIN VERIFICATION FAILED:', err);
  process.exit(1);
});
