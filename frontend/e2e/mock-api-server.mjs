import http from 'node:http';

const PORT = Number(process.env.E2E_API_PORT || 5000);

function createInitialState() {
  return {
    simulateNewsUnavailable: false,
    coldStartRemainingHits: 0,
    coldStartMode: '503',
    contactSubmissionsCount: 0,
    authUser: null,
    settings: {
      siteName: 'Kalka Co. Media Consultancy',
      siteTagline: 'Strategic Communication. Lasting Impact.',
      siteDescription:
        'Strategic communications, media relations, and crisis advisory across India.',
      contactEmail: 'kalkacomediaconsultancy@gmail.com',
      contactPhone: '+91 87450 01570 / +91 76830 15257',
      whatsappNumber: '+91 87450 01570',
      businessHours: '09:30 AM – 06:30 PM IST',
      primaryOffice: 'Faridabad, Haryana 121003',
      socialLinks: {
        linkedin: 'https://linkedin.com/company/kalka-co',
      },
      seoDefaults: {
        title: 'Kalka Co. Media Consultancy',
        description: 'Strategic Communication & Public Relations Consultancy.',
        ogImage: '/assets/social/og-default.jpg',
      },
      isMaintenanceMode: false,
      updatedAt: '2026-11-28T09:00:00.000Z',
    },
    services: [
      {
        _id: 'svc-1',
        name: 'Strategic Public Relations',
        slug: 'strategic-public-relations',
        tagline: 'Reputation counsel and narrative alignment.',
        shortDescription: 'Strategic PR counsel for corporate leadership.',
        overview: 'Executive communications and institutional media engagement.',
        featured: true,
        status: 'published',
      },
    ],
    industries: [
      {
        _id: 'ind-1',
        name: 'Technology & AI',
        slug: 'technology-ai',
        summary: 'Narrative counsel for high-growth technology enterprises.',
        featured: true,
        status: 'published',
      },
    ],
    blogs: [
      {
        _id: 'blog-1',
        title: 'Navigating Regulatory Scrutiny in Digital Finance',
        slug: 'navigating-regulatory-scrutiny',
        excerpt: 'Structured stakeholder briefing frameworks under regulatory review.',
        content: '## Key Framework\nClear factual briefings preserve trust.',
        category: 'Crisis Advisory',
        publishedAt: '2026-11-15T10:00:00.000Z',
        status: 'published',
      },
    ],
    news: [
      {
        _id: 'news-1',
        title: 'Kalka Co. Expands Delhi NCR Crisis Advisory Desk',
        slug: 'kalka-expands-delhi-ncr-crisis-desk',
        summary: 'Dedicated rapid-response communications team launched in NCR.',
        content: 'Full announcement details for enterprise partners.',
        category: 'Announcement',
        publishedAt: '2026-11-20T09:00:00.000Z',
        status: 'published',
      },
    ],
    offices: [
      {
        _id: 'off-1',
        name: 'Faridabad Headquarters',
        city: 'Faridabad',
        state: 'Haryana',
        country: 'India',
        address: 'Sector 28 Executive Enclave, Faridabad 121003',
        phone: '+91 87450 01570',
        email: 'desk@kalka.co',
        isHeadquarters: true,
        status: 'published',
        displayOrder: 1,
      },
    ],
    careers: [
      {
        _id: 'career-1',
        title: 'Senior Communications Strategist',
        slug: 'senior-communications-strategist',
        department: 'Corporate Advisory',
        location: 'Faridabad / NCR',
        employmentType: 'Full-Time',
        summary: 'Advise leadership teams on strategic corporate narratives and media relations.',
        description: 'Lead client mandates across corporate communications and media briefings.',
        responsibilities: ['Lead client editorial strategy and briefing preparation.'],
        requirements: ['5+ years in corporate PR or strategic communications.'],
        active: true,
        status: 'published',
        applicationsAvailable: false,
      },
    ],
    mediaAssets: [
      {
        _id: 'media-1',
        title: 'NCR Briefing Cover',
        tags: ['news'],
        category: 'news',
        storageProvider: 'cloudinary',
        publicId: 'kalka/news/briefing-cover',
        folder: 'kalka/news',
        originalFilename: 'briefing-cover.png',
        mimeType: 'image/png',
        format: 'png',
        resourceType: 'image',
        bytes: 8420,
        width: 1200,
        height: 630,
        checksumSha256: 'a'.repeat(64),
        lifecycleStatus: 'active',
        secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/kalka/news/briefing-cover.png',
        createdAt: '2026-11-28T08:00:00.000Z',
        updatedAt: '2026-11-28T08:00:00.000Z',
      },
    ],
    leads: [
      {
        _id: 'lead-1',
        fullName: 'Rohan Malhotra',
        email: 'rohan@enterprise.in',
        phone: '+91 98111 22334',
        company: 'Enterprise Group',
        enquiryType: 'GENERAL',
        urgency: 'standard',
        message: 'Interested in quarterly reputation retainer.',
        source: 'CONTACT_FORM',
        status: 'NEW',
        priority: 'MEDIUM',
        isArchived: false,
        notes: [],
        consent: true,
        createdAt: '2026-11-28T08:00:00.000Z',
        updatedAt: '2026-11-28T08:00:00.000Z',
      },
    ],
    users: [
      {
        _id: 'u-super',
        name: 'Founder Admin',
        email: 'founder@kalka.co',
        role: 'SUPER_ADMIN',
        active: true,
      },
      {
        _id: 'u-editor',
        name: 'Desk Editor',
        email: 'editor@kalka.co',
        role: 'EDITOR',
        active: true,
      },
    ],
  };
}

let state = createInitialState();

function getPermissionsForRole(role) {
  switch (role) {
    case 'SUPER_ADMIN':
      return [
        'content:view',
        'content:edit',
        'content:publish',
        'news:view',
        'news:manage',
        'news:publish',
        'media:view',
        'media:upload',
        'media:manage',
        'media:delete',
        'leads:view',
        'leads:manage',
        'leads:delete',
        'careers:view',
        'careers:manage',
        'applications:view',
        'applications:manage',
        'applications:download',
        'applications:archive',
        'applications:delete',
        'settings:view',
        'settings:manage',
        'offices:view',
        'offices:manage',
        'users:view',
        'users:manage',
      ];
    case 'EDITOR':
      return [
        'content:view',
        'content:edit',
        'news:view',
        'news:manage',
        'media:view',
        'media:upload',
        'careers:view',
      ];
    default:
      return [];
  }
}

function sendJson(req, res, statusCode, payload) {
  const origin = req.headers.origin;
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Vary'] = 'Origin';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const { pathname } = url;

  if (req.method === 'OPTIONS') {
    const origin = req.headers.origin || '*';
    res.writeHead(204, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,Cookie,X-Requested-With',
    });
    res.end();
    return;
  }

  // Test control endpoint for Playwright state reset / auth simulation
  if (pathname === '/api/__e2e/reset' && req.method === 'POST') {
    state = createInitialState();
    return sendJson(req, res, 200, { success: true });
  }
  if (pathname === '/api/__e2e/session' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.role) {
      state.authUser = null;
    } else {
      state.authUser = {
        id: body.role === 'SUPER_ADMIN' ? 'u-super' : 'u-editor',
        name: body.role === 'SUPER_ADMIN' ? 'Founder Admin' : 'Desk Editor',
        email: body.role === 'SUPER_ADMIN' ? 'founder@kalka.co' : 'editor@kalka.co',
        role: body.role,
        active: true,
        permissions: getPermissionsForRole(body.role),
      };
    }
    if (typeof body.simulateNewsUnavailable === 'boolean') {
      state.simulateNewsUnavailable = body.simulateNewsUnavailable;
    }
    if (typeof body.coldStartRemainingHits === 'number') {
      state.coldStartRemainingHits = Math.max(0, body.coldStartRemainingHits);
    }
    if (body.coldStartMode === 'html' || body.coldStartMode === '503') {
      state.coldStartMode = body.coldStartMode;
    }
    return sendJson(req, res, 200, { success: true, data: state.authUser });
  }

  function consumeColdStartIfActive() {
    if (state.coldStartRemainingHits > 0) {
      state.coldStartRemainingHits -= 1;
      if (state.coldStartMode === 'html') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end('<!DOCTYPE html><html><body>Render Service Starting...</body></html>');
        return true;
      }
      sendJson(req, res, 503, {
        success: false,
        data: { ready: false, readiness: 'unavailable', status: 'unavailable' },
        error: { code: 'DATABASE_UNAVAILABLE', message: 'Backend is starting up' },
      });
      return true;
    }
    return false;
  }

  if (pathname === '/api/health') {
    if (consumeColdStartIfActive()) return;
    return sendJson(req, res, 200, {
      success: true,
      data: {
        ready: true,
        readiness: 'ready',
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: 1200,
        environment: 'test',
        database: 'connected',
      },
    });
  }

  // Public CMS endpoints
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.max(1, Number(url.searchParams.get('limit') || 20));
  const buildMeta = (total) => ({
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  });

  if (pathname === '/api/settings' && req.method === 'GET') {
    return sendJson(req, res, 200, { success: true, data: state.settings });
  }
  if (pathname === '/api/services' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      success: true,
      data: state.services,
      meta: buildMeta(state.services.length),
    });
  }
  if (pathname === '/api/industries' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      success: true,
      data: state.industries,
      meta: buildMeta(state.industries.length),
    });
  }
  if (pathname === '/api/blogs' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      success: true,
      data: state.blogs,
      meta: buildMeta(state.blogs.length),
    });
  }
  if (pathname === '/api/news' && req.method === 'GET') {
    if (consumeColdStartIfActive()) return;
    if (state.simulateNewsUnavailable) {
      return sendJson(req, res, 503, {
        success: false,
        error: { code: 'DATABASE_UNAVAILABLE', message: 'Simulated database outage' },
      });
    }
    const published = state.news.filter((n) => n.status === 'published');
    return sendJson(req, res, 200, {
      success: true,
      data: published,
      meta: buildMeta(published.length),
    });
  }
  if (pathname === '/api/offices' && req.method === 'GET') {
    const published = state.offices.filter((o) => o.status === 'published');
    return sendJson(req, res, 200, {
      success: true,
      data: published,
      meta: buildMeta(published.length),
    });
  }
  if (pathname === '/api/careers' && req.method === 'GET') {
    const published = state.careers.filter((c) => c.status === 'published' && c.active);
    return sendJson(req, res, 200, {
      success: true,
      data: published,
      meta: buildMeta(published.length),
    });
  }
  if (pathname.startsWith('/api/careers/') && req.method === 'GET') {
    const slug = decodeURIComponent(pathname.slice('/api/careers/'.length));
    const found = state.careers.find((c) => c.slug === slug && c.status === 'published' && c.active);
    if (!found) {
      return sendJson(req, res, 404, { success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
    }
    return sendJson(req, res, 200, { success: true, data: found });
  }
  if (
    ['/api/clients', '/api/case-studies', '/api/media-mentions', '/api/awards', '/api/gallery', '/api/team'].includes(
      pathname
    ) &&
    req.method === 'GET'
  ) {
    return sendJson(req, res, 200, {
      success: true,
      data: [],
      meta: buildMeta(0),
    });
  }

  if ((pathname === '/api/contact' || pathname === '/api/leads') && req.method === 'POST') {
    if (consumeColdStartIfActive()) return;
    const body = await readJsonBody(req);
    state.contactSubmissionsCount += 1;
    const created = {
      _id: `lead-${Date.now()}`,
      fullName: body.fullName,
      email: body.email,
      phone: body.phone,
      company: body.company,
      enquiryType: 'GENERAL',
      urgency: body.urgency || 'standard',
      message: body.message,
      source: body.source || 'CONTACT_FORM',
      status: 'NEW',
      priority: 'MEDIUM',
      isArchived: false,
      notes: [],
      consent: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    state.leads.unshift(created);
    return sendJson(req, res, 201, {
      success: true,
      message: 'Strategic consultation brief received.',
      data: {
        reference: `KCO-E2E-${state.leads.length}`,
        status: 'NEW',
        fullName: created.fullName,
        company: created.company,
      },
    });
  }

  // Auth /Me & Admin API
  if (pathname === '/api/auth/me' && req.method === 'GET') {
    if (consumeColdStartIfActive()) return;
    if (!state.authUser) {
      return sendJson(req, res, 401, {
        success: false,
        error: { code: 'UNAUTHENTICATED', message: 'Not authenticated' },
      });
    }
    return sendJson(req, res, 200, { success: true, data: state.authUser });
  }

  if (pathname === '/api/admin/dashboard' && req.method === 'GET') {
    if (!state.authUser) return sendJson(req, res, 401, { success: false });
    const metrics = {
      news: {
        published: state.news.filter((n) => n.status === 'published').length,
        draft: state.news.filter((n) => n.status === 'draft').length,
        total: state.news.length,
      },
      offices: {
        published: state.offices.filter((o) => o.status === 'published').length,
        draft: 0,
        total: state.offices.length,
      },
      mediaLibrary: {
        active: state.mediaAssets.length,
        attentionNeeded: 0,
      },
    };
    if (state.authUser.role === 'SUPER_ADMIN') {
      metrics.leads = {
        newCount: state.leads.filter((l) => l.status === 'NEW' && !l.isArchived).length,
        urgentOpen: 0,
        activeTotal: state.leads.filter((l) => !l.isArchived).length,
      };
      metrics.users = {
        active: state.users.filter((u) => u.active).length,
        total: state.users.length,
      };
    }
    return sendJson(req, res, 200, {
      success: true,
      data: {
        role: state.authUser.role,
        metrics,
        recentUpdates: [
          {
            module: 'news',
            id: state.news[0]._id,
            title: state.news[0].title,
            status: state.news[0].status,
            updatedAt: state.news[0].publishedAt,
            href: `/admin/news/${state.news[0]._id}/edit`,
          },
        ],
      },
    });
  }

  if (pathname === '/api/admin/media-assets' && req.method === 'GET') {
    if (!state.authUser) return sendJson(req, res, 401, { success: false });
    return sendJson(req, res, 200, {
      success: true,
      data: state.mediaAssets,
      meta: {
        total: state.mediaAssets.length,
        page: 1,
        limit: 24,
        totalPages: 1,
        storage: {
          provider: 'disabled',
          configured: false,
          permanentDeleteEnabled: false,
          reason: 'Zero-cost budget mode: remote Cloudinary uploads and permanent deletes are disabled.',
        },
      },
    });
  }

  if (pathname === '/api/admin/news' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      success: true,
      data: state.news,
      meta: { total: state.news.length, page: 1, limit: 20, totalPages: 1 },
    });
  }
  if (pathname === '/api/admin/news' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const canPublish = state.authUser?.permissions?.includes('news:publish');
    if (body.status === 'published' && !canPublish) {
      return sendJson(req, res, 403, {
        success: false,
        error: { code: 'FORBIDDEN', message: 'Publishing news requires news:publish permission. Save as draft instead.' },
      });
    }
    const created = {
      _id: `news-${Date.now()}`,
      ...body,
      publishedAt: body.publishedAt || new Date(Date.now() - 5000).toISOString(),
    };
    state.news.unshift(created);
    return sendJson(req, res, 201, { success: true, data: created });
  }
  const newsDetailMatch = pathname.match(/^\/api\/admin\/news\/([^/]+)$/);
  if (newsDetailMatch && req.method === 'GET') {
    const found = state.news.find((n) => n._id === newsDetailMatch[1]);
    if (!found) return sendJson(req, res, 404, { success: false });
    return sendJson(req, res, 200, { success: true, data: found });
  }
  if (newsDetailMatch && req.method === 'PATCH') {
    const body = await readJsonBody(req);
    const target = state.news.find((n) => n._id === newsDetailMatch[1]);
    if (!target) return sendJson(req, res, 404, { success: false });
    const canPublish = state.authUser?.permissions?.includes('news:publish');
    if (!canPublish && (target.status !== 'draft' || (body.status !== undefined && body.status !== 'draft'))) {
      return sendJson(req, res, 403, {
        success: false,
        error: { code: 'FORBIDDEN', message: 'Publishing, unpublishing, archiving, or editing non-draft news requires news:publish permission.' },
      });
    }
    Object.assign(target, body);
    return sendJson(req, res, 200, { success: true, data: target });
  }
  if (newsDetailMatch && req.method === 'DELETE') {
    if (!state.authUser?.permissions?.includes('news:publish')) {
      return sendJson(req, res, 403, { success: false, error: { code: 'FORBIDDEN', message: 'Requires news:publish' } });
    }
    state.news = state.news.filter((n) => n._id !== newsDetailMatch[1]);
    return sendJson(req, res, 200, { success: true, data: { deleted: true } });
  }

  if (pathname === '/api/admin/settings' && req.method === 'GET') {
    return sendJson(req, res, 200, { success: true, data: state.settings });
  }
  if (pathname === '/api/admin/settings' && (req.method === 'PUT' || req.method === 'PATCH')) {
    const body = await readJsonBody(req);
    state.settings = {
      ...state.settings,
      ...body,
      updatedAt: new Date().toISOString(),
    };
    return sendJson(req, res, 200, { success: true, data: state.settings });
  }

  if (pathname === '/api/admin/leads' && req.method === 'GET') {
    const showArchived = url.searchParams.get('archived') === 'true';
    const filtered = state.leads.filter((l) => Boolean(l.isArchived) === showArchived);
    return sendJson(req, res, 200, {
      success: true,
      data: filtered,
      meta: { total: filtered.length, page: 1, limit: 20, totalPages: 1 },
    });
  }
  if (pathname === '/api/admin/leads/assignees' && req.method === 'GET') {
    return sendJson(req, res, 200, { success: true, data: [state.users[0]] });
  }
  const leadDetailMatch = pathname.match(/^\/api\/admin\/leads\/([^/]+)$/);
  if (leadDetailMatch && req.method === 'GET') {
    const found = state.leads.find((l) => l._id === leadDetailMatch[1]);
    if (!found) return sendJson(req, res, 404, { success: false });
    return sendJson(req, res, 200, { success: true, data: found });
  }
  const leadArchiveMatch = pathname.match(/^\/api\/admin\/leads\/([^/]+)\/archive$/);
  if (leadArchiveMatch && (req.method === 'PATCH' || req.method === 'POST')) {
    const body = await readJsonBody(req);
    const target = state.leads.find((l) => l._id === leadArchiveMatch[1]);
    if (!target) return sendJson(req, res, 404, { success: false });
    target.isArchived = Boolean(body.archived ?? body.isArchived);
    target.updatedAt = new Date().toISOString();
    return sendJson(req, res, 200, { success: true, data: target });
  }

  if (pathname === '/api/admin/users' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      success: true,
      data: state.users,
      meta: { total: state.users.length, page: 1, limit: 20, totalPages: 1 },
    });
  }

  if (pathname.startsWith('/api/admin/')) {
    return sendJson(req, res, 200, {
      success: true,
      data: [],
      meta: { total: 0, page: 1, limit: 20, totalPages: 1 },
    });
  }

  return sendJson(req, res, 404, {
    success: false,
    error: { code: 'NOT_FOUND', message: `Unhandled mock route: ${pathname}` },
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`E2E Mock API Server listening cleanly on http://127.0.0.1:${PORT}`);
});
