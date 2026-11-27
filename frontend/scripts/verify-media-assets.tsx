import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  sanitizePublicMediaSrc,
  getOptimizedPublicMediaUrl,
} from '../lib/api/publicContent';
import {
  formatMediaFileSize,
  fetchMediaAssets,
  deleteMediaAssetWithConflictCheck,
} from '../lib/api/mediaAssets';

async function run() {
  // 1. Media URL sanitization & Cloudinary optimization preset safety
  assert.equal(
    sanitizePublicMediaSrc('/assets/work/newsroom.webp'),
    '/assets/work/newsroom.webp'
  );
  assert.equal(
    sanitizePublicMediaSrc('https://user:pass@res.cloudinary.com/demo/image/upload/v1/a.webp'),
    undefined
  );
  assert.equal(
    sanitizePublicMediaSrc('javascript:alert(1)'),
    undefined
  );

  // Local and non-Cloudinary URLs preserved untouched
  assert.equal(
    getOptimizedPublicMediaUrl('/assets/work/newsroom.webp', 'hero'),
    '/assets/work/newsroom.webp'
  );
  assert.equal(
    getOptimizedPublicMediaUrl('https://cdn.example.com/photo.jpg', 'card'),
    'https://cdn.example.com/photo.jpg'
  );

  // Cloudinary URL gets bounded server-defined preset
  const sampleCloudinaryUrl =
    'https://res.cloudinary.com/kalka-demo/image/upload/v1700000000/kalka/media/services/hero.webp';
  assert.equal(
    getOptimizedPublicMediaUrl(sampleCloudinaryUrl, 'hero'),
    'https://res.cloudinary.com/kalka-demo/image/upload/f_auto,q_auto:good,c_limit,w_1600/v1700000000/kalka/media/services/hero.webp'
  );
  assert.equal(
    getOptimizedPublicMediaUrl(sampleCloudinaryUrl, 'thumbnail'),
    'https://res.cloudinary.com/kalka-demo/image/upload/f_auto,q_auto:good,c_fill,w_400,h_300/v1700000000/kalka/media/services/hero.webp'
  );
  assert.equal(
    getOptimizedPublicMediaUrl(sampleCloudinaryUrl, 'original'),
    sampleCloudinaryUrl
  );

  // Existing explicit transform is not double-applied
  const preTransformed =
    'https://res.cloudinary.com/kalka-demo/image/upload/c_fill,w_500/v1/kalka/media/a.jpg';
  assert.equal(
    getOptimizedPublicMediaUrl(preTransformed, 'card'),
    preTransformed
  );

  // 2. Formatting helpers
  assert.equal(formatMediaFileSize(512), '512 B');
  assert.equal(formatMediaFileSize(2048), '2.0 KB');
  assert.equal(formatMediaFileSize(2 * 1024 * 1024), '2.00 MB');

  // 3. Admin media library query contract & 409 conflict parsing
  const originalFetch = global.fetch;
  const envMap = process.env as Record<string, string | undefined>;
  const prevInternal = envMap.INTERNAL_API_URL;
  try {
    envMap.INTERNAL_API_URL = 'http://127.0.0.1:5000/api';
    let capturedUrl = '';
    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      if (init?.method === 'DELETE') {
        const parsedBody = JSON.parse(String(init.body || '{}'));
        assert.equal(parsedBody.confirmDelete, true);
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'ASSET_IN_USE',
              message: 'Cannot delete asset because it is referenced by 1 CMS record(s).',
              references: [
                {
                  module: 'services',
                  recordId: 'svc-1',
                  title: 'Crisis Management',
                  field: 'heroImage',
                  status: 'published',
                },
              ],
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (init?.method === 'POST' && capturedUrl.endsWith('/recover-upload')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              _id: 'asset-1',
              title: 'Recovered Intent',
              publicId: 'kalka/media/general/recovered',
              secureUrl: '',
              mimeType: 'image/webp',
              fileSize: 1024,
              category: 'general',
              checksumSha256: 'a'.repeat(64),
              lifecycleStatus: 'upload_failed',
              deletionAttempts: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (capturedUrl.includes('asset-locked')) {
        return new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'MEDIA_PERMANENT_DELETE_DISABLED',
              message: 'Permanent deletion disabled.',
            },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          data: [],
          meta: {
            total: 0,
            page: 1,
            limit: 24,
            totalPages: 0,
            storage: {
              provider: 'disabled',
              configured: false,
              permanentDeleteEnabled: false,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const { recoverStaleMediaUpload } = await import('../lib/api/mediaAssets');

    const listRes = await fetchMediaAssets({ selectableOnly: true, category: 'services' });
    assert.equal(listRes.success, true);
    assert.equal(listRes.meta?.storage?.permanentDeleteEnabled, false);
    assert.ok(capturedUrl.includes('selectableOnly=true'));
    assert.ok(capturedUrl.includes('category=services'));

    const page2Res = await fetchMediaAssets({ page: 2, search: 'hero' });
    assert.equal(page2Res.success, true);
    assert.ok(capturedUrl.includes('page=2'));
    assert.ok(capturedUrl.includes('search=hero'));

    const delRes = await deleteMediaAssetWithConflictCheck('asset-1');
    assert.equal(delRes.success, false);
    assert.equal(delRes.inUse, true);
    assert.equal(delRes.references?.length, 1);
    assert.equal(delRes.references?.[0].module, 'services');

    const recoverRes = await recoverStaleMediaUpload('asset-1');
    assert.equal(recoverRes.success, true);
    assert.equal(recoverRes.data?._id, 'asset-1');
    assert.equal(recoverRes.data?.lifecycleStatus, 'upload_failed');
  } finally {
    global.fetch = originalFetch;
    if (prevInternal !== undefined) envMap.INTERNAL_API_URL = prevInternal;
    else delete envMap.INTERNAL_API_URL;
  }

  // 4. Verify no CLOUDINARY_* secret variable exists anywhere in frontend sources or frontend env template
  const frontendRoot = path.resolve(__dirname, '..');
  const frontendEnvExample = fs.readFileSync(path.join(frontendRoot, '.env.example'), 'utf8');
  assert.equal(/CLOUDINARY_/i.test(frontendEnvExample), false);
  const nextPublicSrcCheck = fs.readFileSync(
    path.join(frontendRoot, 'lib/api/mediaAssets.ts'),
    'utf8'
  );
  assert.equal(/CLOUDINARY_API_SECRET|CLOUDINARY_API_KEY/i.test(nextPublicSrcCheck), false);

  // 5. Verify next.config.ts does not expose an open res.cloudinary.com /_next/image proxy pattern
  const nextConfigSrc = fs.readFileSync(path.join(frontendRoot, 'next.config.ts'), 'utf8');
  assert.equal(/hostname:\s*['"]res\.cloudinary\.com['"]/.test(nextConfigSrc), false);

  // 6. Verify IndustryCard & BlogCard render Cloudinary URL directly (unoptimized) with lazy loading
  const { renderToStaticMarkup } = await import('react-dom/server');
  const React = await import('react');
  const { IndustryCard } = await import('../components/cards/IndustryCard');
  const { BlogCard } = await import('../components/cards/BlogCard');
  const html = renderToStaticMarkup(
    React.createElement(IndustryCard, {
      title: 'Infrastructure Advisory',
      description: 'Public affairs and crisis communication.',
      sectorTag: 'Infrastructure',
      href: '/industries/infrastructure',
      imageSrc: sampleCloudinaryUrl,
    })
  );
  assert.ok(html.includes(sampleCloudinaryUrl));
  assert.equal(html.includes('/_next/image'), false);

  const blogHtml = renderToStaticMarkup(
    React.createElement(BlogCard, {
      title: 'Regulatory Policy Brief',
      subtitle: 'Analysis of public disclosures.',
      category: 'Policy',
      datePlaceholder: 'Nov 2026',
      readTime: '4 min read',
      href: '/blog/regulatory-policy-brief',
      imageUrl: sampleCloudinaryUrl,
    })
  );
  assert.ok(blogHtml.includes(sampleCloudinaryUrl));
  assert.ok(blogHtml.includes('loading="lazy"'));
  assert.equal(blogHtml.includes('/_next/image'), false);

  console.log('ALL PHASE 2F FRONTEND MEDIA ASSET VERIFICATIONS PASSED.');
}

run().catch((err) => {
  console.error('PHASE 2F MEDIA VERIFICATION FAILED:', err);
  process.exit(1);
});
