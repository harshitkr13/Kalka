import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getApiBaseUrl, resolveApiUrl } from '../lib/api';
import {
  getPublicServicesState,
  getPublicIndustriesState,
  getPublicInsightsState,
  getPublicNewsState,
  getPublicClientsState,
  getPublicCareerBySlugState,
  computePublishedCategoryCounts,
  sanitizePublicMediaSrc,
  sanitizePublicExternalUrl,
} from '../lib/api/publicContent';
import { SafeMarkdown, sanitizeMarkdownUrl } from '../components/editorial/SafeMarkdown';
import { ArticleJsonLd, serializeSafeJsonLd } from '../components/seo/JsonLd';
import sitemap from '../app/sitemap';

const FIVE_MIB = 5 * 1024 * 1024;

function makePagedMeta(total: number, page = 1, limit = 100) {
  return {
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function makeExactJsonPayload(targetBytes: number): string {
  const prefix = '{"success":true,"data":[],"pad":"';
  const suffix = '"}';
  const padLen = targetBytes - Buffer.byteLength(prefix, 'utf8') - Buffer.byteLength(suffix, 'utf8');
  assert.ok(padLen >= 0);
  return `${prefix}${'a'.repeat(padLen)}${suffix}`;
}

async function run() {
  // 1. Server & normalization URL checks
  const envMap = process.env as Record<string, string | undefined>;
  const prevInternal = envMap.INTERNAL_API_URL;
  const prevPublic = envMap.NEXT_PUBLIC_API_URL;
  const prevNodeEnv = envMap.NODE_ENV;

  try {
    envMap.NODE_ENV = 'production';
    delete envMap.INTERNAL_API_URL;
    delete envMap.NEXT_PUBLIC_API_URL;
    assert.throws(() => getApiBaseUrl(), /Missing server API configuration/);

    envMap.NEXT_PUBLIC_API_URL = '/api';
    assert.throws(() => getApiBaseUrl(), /Invalid server API configuration/);

    envMap.NEXT_PUBLIC_API_URL = 'http://localhost:5000/api';
    assert.throws(() => getApiBaseUrl(), /cannot fall back to loopback NEXT_PUBLIC_API_URL/);

    // Verify public CMS fetcher surfaces configuration errors cleanly rather than swallowing into 'unavailable'
    await assert.rejects(async () => getPublicServicesState(), /Invalid server API configuration/);
    delete envMap.NEXT_PUBLIC_API_URL;

    envMap.INTERNAL_API_URL = '/api';
    assert.throws(() => getApiBaseUrl(), /relative URL/);

    envMap.INTERNAL_API_URL = 'https://api.example.com/';
    assert.equal(getApiBaseUrl(), 'https://api.example.com/api');

    envMap.INTERNAL_API_URL = 'https://api.example.com/api///';
    assert.equal(getApiBaseUrl(), 'https://api.example.com/api');

    envMap.INTERNAL_API_URL = 'https://api.example.com/api/api/';
    assert.equal(getApiBaseUrl(), 'https://api.example.com/api');
    assert.equal(
      resolveApiUrl(getApiBaseUrl(), '/api/services'),
      'https://api.example.com/api/services'
    );

    envMap.INTERNAL_API_URL = 'http://127.0.0.1:5000/api';
  } finally {
    if (prevNodeEnv !== undefined) envMap.NODE_ENV = prevNodeEnv;
    else delete envMap.NODE_ENV;
  }

  // 2. URL & Media XSS / backslash redirect checks
  assert.equal(sanitizePublicMediaSrc('/assets/work/newsroom.webp'), '/assets/work/newsroom.webp');
  assert.equal(sanitizePublicMediaSrc('/\\evil.example.com/x.png'), undefined);
  assert.equal(sanitizePublicMediaSrc('//evil.example.com/a.png'), undefined);
  assert.equal(sanitizePublicMediaSrc('javascript:alert(1)'), undefined);
  assert.equal(sanitizePublicMediaSrc('data:text/html,<script>'), undefined);
  assert.equal(sanitizePublicMediaSrc('https://cdn.example.com/a.webp'), 'https://cdn.example.com/a.webp');

  assert.equal(sanitizePublicExternalUrl('https://reuters.com/story'), 'https://reuters.com/story');
  assert.equal(sanitizePublicExternalUrl('JaVaScRiPt:alert(1)'), undefined);
  assert.equal(sanitizePublicExternalUrl('https://ok.example/\u0007bad'), undefined);

  assert.equal(sanitizeMarkdownUrl('mailto:team@example.com'), 'mailto:team@example.com');
  assert.equal(sanitizeMarkdownUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeMarkdownUrl('/\\evil.com'), null);
  assert.equal(sanitizeMarkdownUrl('\u0000https://evil.com'), null);

  // 3. SafeMarkdown JSX rendering XSS & syntax checks
  const markdownHtml = renderToStaticMarkup(
    <SafeMarkdown
      content={[
        '# Top Heading',
        '',
        'Intro with **bold**, *italic*, `inlineCode`, and [Safe External](https://example.org) plus [Relative](/services).',
        '',
        'Unsafe: [Trap](javascript:alert(1)) and [Backslash](/\\evil.com) and <script>alert(1)</script> and <img src=x onerror=alert(1)> and <iframe src="x"></iframe>.',
        '',
        '> Executive pull quote.',
        '',
        '- Bullet 1',
        '1. Ordered 1',
        '---',
      ].join('\n')}
    />
  );
  assert.ok(markdownHtml.includes('<h2'));
  assert.ok(markdownHtml.includes('bold</strong>'));
  assert.ok(markdownHtml.includes('<em>italic</em>'));
  assert.ok(markdownHtml.includes('href="https://example.org/"'));
  assert.ok(markdownHtml.includes('rel="noopener noreferrer"'));
  assert.ok(markdownHtml.includes('href="/services"'));
  assert.ok(!markdownHtml.includes('javascript:alert'));
  assert.ok(!markdownHtml.includes('/\\evil.com'));
  assert.ok(!markdownHtml.includes('<script>alert(1)</script>'));
  assert.ok(markdownHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!markdownHtml.includes('<iframe'));
  assert.ok(!markdownHtml.includes('<img'));
  assert.ok(markdownHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));

  // 4. JSON-LD script breakout escaping
  const rawSerialized = serializeSafeJsonLd({ title: 'Test </script><script>alert(1)</script>' });
  assert.ok(!rawSerialized.includes('</script>'));
  const jsonLdMarkup = renderToStaticMarkup(
    <ArticleJsonLd
      title="Bad </script><script>xss()</script>"
      description="Summary & > <"
      url="https://kalka.co/insights/test"
      authorName="Desk"
    />
  );
  assert.ok(!jsonLdMarkup.includes('</script><script>'));
  assert.ok(jsonLdMarkup.includes('\\u003c/script\\u003e'));

  // 5. Category counts accuracy
  assert.deepEqual(
    computePublishedCategoryCounts([
      { category: 'Crisis Advisory' },
      { category: 'Crisis Advisory' },
      { category: 'Media Strategy' },
    ]),
    [
      { id: 'all', label: 'All Perspectives', count: 3 },
      { id: 'Crisis Advisory', label: 'Crisis Advisory', count: 2 },
      { id: 'Media Strategy', label: 'Media Strategy', count: 1 },
    ]
  );

  const origFetch = globalThis.fetch;
  const origDateNow = Date.now;
  const origSetTimeout = globalThis.setTimeout;

  try {
    // 6. Response size, streaming UTF-8 multibyte, cancellation, and error classification tests

    // 6a. Exact 5 MiB valid JSON response passes
    {
      const exact5Mib = makeExactJsonPayload(FIVE_MIB);
      assert.equal(Buffer.byteLength(exact5Mib, 'utf8'), FIVE_MIB);
      globalThis.fetch = async () =>
        new Response(exact5Mib, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      const res = await getPublicInsightsState({ limit: 12 });
      assert.equal(res.status, 'ok');
    }

    // 6b. 5 MiB + 1 byte chunked stream without Content-Length stops immediately & cancels reader
    {
      let pulledChunks = 0;
      let streamCancelled = false;
      const chunkBytes = 1024 * 1024;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulledChunks++;
          if (pulledChunks === 1) {
            controller.enqueue(new TextEncoder().encode('{"success":true,"data":[],"pad":"'));
          } else if (pulledChunks <= 8) {
            controller.enqueue(new Uint8Array(chunkBytes).fill(97)); // 'a'
          } else {
            controller.enqueue(new TextEncoder().encode('"}'));
            controller.close();
          }
        },
        cancel() {
          streamCancelled = true;
        },
      });
      globalThis.fetch = async () =>
        new Response(stream, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      const res = await getPublicInsightsState({ limit: 12 });
      assert.equal(res.status, 'unavailable');
      assert.equal(streamCancelled, true);
      assert.ok(pulledChunks <= 7, `Expected stream to stop promptly, pulledChunks=${pulledChunks}`);
    }

    // 6c. Oversized Content-Length header rejected & stream cancelled BEFORE reading any chunk
    {
      let pulled = false;
      let streamCancelled = false;
      const stream = new ReadableStream<Uint8Array>(
        {
          pull() {
            pulled = true;
          },
          cancel() {
            streamCancelled = true;
          },
        },
        { highWaterMark: 0 }
      );
      const fakeRes = {
        status: 200,
        ok: true,
        headers: new Headers({
          'content-type': 'application/json',
          'content-length': String(FIVE_MIB + 1),
        }),
        body: stream,
      } as unknown as Response;
      globalThis.fetch = async () => fakeRes;
      const res = await getPublicInsightsState({ limit: 12 });
      assert.equal(res.status, 'unavailable');
      assert.equal(pulled, false);
      assert.equal(streamCancelled, true);
    }

    // 6d. Spoofed Content-Length smaller than actual UTF-8 multibyte stream still caught during streaming
    {
      // 3-byte UTF-8 character '€' (0xE2 0x82 0xAC): string.length ~2M chars, UTF-8 bytes ~6M > 5 MiB
      const euroChar = new TextEncoder().encode('€');
      let chunksEmitted = 0;
      let cancelled = false;
      const perChunk = new Uint8Array(300_000 * 3);
      for (let i = 0; i < perChunk.length; i += 3) {
        perChunk.set(euroChar, i);
      }
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksEmitted++;
          if (chunksEmitted <= 8) controller.enqueue(perChunk);
          else controller.close();
        },
        cancel() {
          cancelled = true;
        },
      });
      const fakeRes = {
        status: 200,
        ok: true,
        headers: new Headers({
          'content-type': 'application/json',
          'content-length': '100',
        }),
        body: stream,
      } as unknown as Response;
      globalThis.fetch = async () => fakeRes;
      const res = await getPublicInsightsState({ limit: 12 });
      assert.equal(res.status, 'unavailable');
      assert.equal(cancelled, true);
    }

    // 6e. Multibyte UTF-8 split cleanly across stream chunks decodes intact
    {
      const payload = JSON.stringify({
        success: true,
        data: [
          {
            slug: 'utf8-essay',
            title: 'Strategic 🚀 Counsel — ₹100',
            excerpt: 'Multibyte test.',
            content: 'Detailed markdown body with emoji 🚀 and rupee ₹.',
            category: 'Media Strategy',
            author: { name: 'Desk', role: 'Lead' },
          },
        ],
      });
      const bytes = new TextEncoder().encode(payload);
      const splitPoint = payload.indexOf('🚀') + 2; // Split right in middle of 4-byte emoji
      const byteSplit = new TextEncoder().encode(payload.slice(0, splitPoint)).length - 1;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, byteSplit));
          controller.enqueue(bytes.slice(byteSplit));
          controller.close();
        },
      });
      globalThis.fetch = async () =>
        new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } });
      const res = await getPublicInsightsState({ limit: 12 });
      assert.equal(res.status, 'ok');
      if (res.status === 'ok') {
        assert.equal(res.data[0].title, 'Strategic 🚀 Counsel — ₹100');
      }
    }

    // 6f. Early-return response stream cancellation (404 / HTML / 503), missing body, interrupted stream, invalid JSON
    {
      for (const [status, ct, expected] of [
        [404, 'application/json', 'not_found'],
        [503, 'application/json', 'unavailable'],
        [200, 'text/html', 'unavailable'],
      ] as const) {
        let cancelled = false;
        const stream = new ReadableStream({
          cancel() {
            cancelled = true;
          },
        });
        globalThis.fetch = async () =>
          ({
            status,
            ok: status >= 200 && status < 300,
            headers: new Headers({ 'content-type': ct }),
            body: stream,
          }) as unknown as Response;
        const detail = await getPublicCareerBySlugState('test-role');
        assert.equal(detail.status, expected);
        assert.equal(cancelled, true);
      }

      // Missing body
      globalThis.fetch = async () =>
        ({
          status: 200,
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          body: null,
        }) as unknown as Response;
      assert.equal((await getPublicInsightsState({ limit: 12 })).status, 'unavailable');

      // Interrupted stream
      let interruptedCancel = false;
      globalThis.fetch = async () =>
        new Response(
          new ReadableStream({
            pull(ctrl) {
              ctrl.error(new Error('Connection reset'));
            },
            cancel() {
              interruptedCancel = true;
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      assert.equal((await getPublicInsightsState({ limit: 12 })).status, 'unavailable');
      assert.equal(interruptedCancel, false); // errored stream settles cleanly

      // Malformed JSON & malformed envelope
      globalThis.fetch = async () => new Response('{bad json', { status: 200 });
      assert.equal((await getPublicInsightsState({ limit: 12 })).status, 'unavailable');

      globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
      assert.equal((await getPublicInsightsState({ limit: 12 })).status, 'unavailable');
    }

    // 6g. Timeout during active body consumption
    {
      let abortedDuringStream = false;
      (globalThis as Record<string, unknown>).setTimeout = (
        fn: (...args: unknown[]) => void,
        ms?: number,
        ...args: unknown[]
      ) => {
        const scaled = typeof ms === 'number' && ms >= 1000 ? 15 : ms;
        return origSetTimeout(fn, scaled, ...args);
      };
      globalThis.fetch = async (_url, init) => {
        const signal = init?.signal as AbortSignal;
        const stream = new ReadableStream<Uint8Array>({
          pull() {
            return new Promise((_resolve, reject) => {
              signal?.addEventListener(
                'abort',
                () => {
                  abortedDuringStream = true;
                  reject(new Error('Aborted'));
                },
                { once: true }
              );
            });
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      };
      const res = await getPublicInsightsState({ limit: 12 });
      assert.equal(res.status, 'unavailable');
      assert.equal(abortedDuringStream, true);
      (globalThis as Record<string, unknown>).setTimeout = origSetTimeout;
    }

    // 7. Pagination validation, >100 items, cap=20, >cap rejection, duplicates, & aggregate deadline

    // 7a. Legitimate empty collection (`total: 0, totalPages: 0`) preserves `status: 'ok', data: []`
    {
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ success: true, data: [], meta: makePagedMeta(0, 1, 100) }), {
          status: 200,
        });
      const res = await getPublicNewsState();
      assert.equal(res.status, 'ok');
      if (res.status === 'ok') assert.equal(res.data.length, 0);
    }

    // 7b. Valid multi-page collection (>100 published records: 120 items across 2 pages)
    {
      const page1Items = Array.from({ length: 100 }, (_, i) => ({
        _id: `id-${i + 1}`,
        slug: `svc-${i + 1}`,
        name: `Service ${i + 1}`,
        shortDescription: `Description ${i + 1}`,
        status: 'published',
      }));
      const page2Items = Array.from({ length: 20 }, (_, i) => ({
        _id: `id-${101 + i}`,
        slug: `svc-${101 + i}`,
        name: `Service ${101 + i}`,
        shortDescription: `Description ${101 + i}`,
        status: 'published',
      }));
      globalThis.fetch = async (url) => {
        const u = new URL(String(url));
        const p = Number(u.searchParams.get('page'));
        return new Response(
          JSON.stringify({
            success: true,
            data: p === 1 ? page1Items : page2Items,
            meta: makePagedMeta(120, p, 100),
          }),
          { status: 200 }
        );
      };
      const res = await getPublicServicesState();
      assert.equal(res.status, 'ok');
      if (res.status === 'ok') {
        assert.equal(res.data.length, 120);
        assert.equal(res.data[119].slug, 'svc-120');
      }
    }

    // 7c. Exact page cap (20 pages = 2,000 items) succeeds with bounded concurrency (<= 4 in batch)
    {
      let maxInFlight = 0;
      let currentInFlight = 0;
      globalThis.fetch = async (url) => {
        currentInFlight++;
        maxInFlight = Math.max(maxInFlight, currentInFlight);
        await Promise.resolve();
        const u = new URL(String(url));
        const p = Number(u.searchParams.get('page'));
        const count = 100;
        const items = Array.from({ length: count }, (_, i) => ({
          _id: `cap-${p}-${i}`,
          slug: `ind-${p}-${i}`,
          name: `Sector ${p}-${i}`,
          description: 'Desc',
          status: 'published',
        }));
        currentInFlight--;
        return new Response(
          JSON.stringify({ success: true, data: items, meta: makePagedMeta(2000, p, 100) }),
          { status: 200 }
        );
      };
      const res = await getPublicIndustriesState();
      assert.equal(res.status, 'ok');
      if (res.status === 'ok') assert.equal(res.data.length, 2000);
      assert.ok(maxInFlight <= 4, `Expected bounded concurrency <= 4, got ${maxInFlight}`);
    }

    // 7d. Reported pages exceeding cap (21 pages = 2,001 items) MUST fail closed (`unavailable`), NEVER silently truncate
    {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ _id: '1', slug: 's1', name: 'S1', shortDescription: 'D1' }],
            meta: makePagedMeta(2001, 1, 100),
          }),
          { status: 200 }
        );
      };
      const res = await getPublicServicesState();
      assert.equal(res.status, 'unavailable');
      assert.equal(calls, 1);
    }

    // 7e. Malformed / contradictory pagination metadata (`NaN`, `Infinity`, `-1`, `1.5`, bad `totalPages`, missing `meta`)
    {
      const badMetas: unknown[] = [
        undefined,
        { total: -1, page: 1, limit: 100, totalPages: 1 },
        { total: 1.5, page: 1, limit: 100, totalPages: 1 },
        { total: 2, page: 1, limit: 100, totalPages: 2 }, // contradictory
        { total: 10, page: 1, limit: 100, totalPages: 0 }, // contradictory
        { total: 'NaN', page: 1, limit: 100, totalPages: 'Infinity' }, // JSON non-number -> NaN internally
      ];
      for (const badMeta of badMetas) {
        globalThis.fetch = async () =>
          new Response(
            JSON.stringify({
              success: true,
              data: [{ _id: 'x', slug: 's', name: 'N', shortDescription: 'D' }],
              ...(badMeta !== undefined ? { meta: badMeta } : {}),
            }),
            { status: 200 }
          );
        const res = await getPublicServicesState();
        assert.equal(res.status, 'unavailable');
      }
    }

    // 7f. Duplicate record identities across pages fails safely (`unavailable`)
    {
      globalThis.fetch = async (url) => {
        const p = Number(new URL(String(url)).searchParams.get('page'));
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                _id: 'same-id-across-pages',
                slug: `svc-p${p}`,
                name: 'Shifted Service',
                shortDescription: 'Desc',
                status: 'published',
              },
            ],
            meta: { total: 101, page: p, limit: 100, totalPages: 2 },
          }),
          { status: 200 }
        );
      };
      const res = await getPublicServicesState();
      assert.equal(res.status, 'unavailable');
    }

    // 7g. Intermediate page failure returns `unavailable` cleanly (no partial success)
    {
      globalThis.fetch = async (url) => {
        const p = Number(new URL(String(url)).searchParams.get('page'));
        if (p === 2) {
          return new Response('Bad Gateway', { status: 502 });
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ _id: 'id-1', slug: 's-1', name: 'N1', description: 'D1' }],
            meta: makePagedMeta(120, 1, 100),
          }),
          { status: 200 }
        );
      };
      const res = await getPublicIndustriesState();
      assert.equal(res.status, 'unavailable');
    }

    // 7h. Aggregate deadline exhaustion halts subsequent pages without starting page 2
    {
      let calls = 0;
      let tick = 0;
      Date.now = () => {
        tick++;
        return tick === 1 ? 1000 : 1000 + 8005;
      };
      globalThis.fetch = async (url) => {
        calls++;
        const p = Number(new URL(String(url)).searchParams.get('page'));
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ _id: `id-${p}`, slug: `s-${p}`, name: `N${p}`, description: 'D' }],
            meta: makePagedMeta(120, p, 100),
          }),
          { status: 200 }
        );
      };
      const res = await getPublicIndustriesState();
      assert.equal(res.status, 'unavailable');
      assert.equal(calls, 1);
      Date.now = origDateNow;
    }

    // 8. End-to-end client, news separation, career contract, and sitemap integration
    {
      globalThis.fetch = async (url) => {
        const s = String(url);
        if (s.includes('/clients?')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                { _id: 'c1', name: 'Approved Brand', approvalStatus: 'APPROVED', status: 'published' },
                { _id: 'c2', name: 'Pending Brand', approvalStatus: 'PENDING_APPROVAL', status: 'published' },
                { _id: 'c3', name: 'Confidential Restricted', approvalStatus: 'RESTRICTED', status: 'published' },
              ],
              meta: makePagedMeta(3, 1, 100),
            }),
            { status: 200 }
          );
        }
        if (s.includes('/careers/role-a')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                slug: 'role-a',
                title: 'Advisor',
                applicationsAvailable: false,
                responsibilities: ['Valid item', 123, null],
                requirements: ['Lead counsel'],
              },
            }),
            { status: 200 }
          );
        }
        if (s.includes('/services?')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                {
                  _id: 'svc-1',
                  slug: 'service-live',
                  name: 'Live Service',
                  tagline: 'Live Tagline',
                  shortDescription: 'S1',
                  status: 'published',
                  updatedAt: '2026-11-20T10:00:00.000Z',
                },
              ],
              meta: makePagedMeta(1, 1, 100),
            }),
            { status: 200 }
          );
        }
        if (s.includes('/industries?')) {
          return new Response('Bad Gateway', { status: 503 });
        }
        if (s.includes('/blogs?')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                {
                  _id: 'b-1',
                  slug: 'live-essay',
                  title: 'Live Essay',
                  excerpt: 'Summary',
                  pullQuote: 'Authority is earned.',
                  content: 'Body text.',
                  category: 'Media Strategy',
                  author: { name: 'Director', role: 'Advisory' },
                  publishedAt: '2026-11-27T00:00:00.000Z',
                },
              ],
              meta: makePagedMeta(1, 1, 100),
            }),
            { status: 200 }
          );
        }
        if (s.includes('/case-studies?') || s.includes('/careers?')) {
          return new Response(
            JSON.stringify({ success: true, data: [], meta: makePagedMeta(0, 1, 100) }),
            { status: 200 }
          );
        }
        throw new Error(`Unexpected URL: ${s}`);
      };

      const clients = await getPublicClientsState();
      assert.equal(clients.status, 'ok');
      if (clients.status === 'ok') {
        assert.equal(clients.data.length, 1);
        assert.equal(clients.data[0].name, 'Approved Brand');
      }

      const career = await getPublicCareerBySlugState('role-a');
      assert.equal(career.status, 'found');
      if (career.status === 'found') {
        assert.equal(career.applicationsAvailable, false);
        assert.deepEqual(career.role.responsibilities, ['Valid item']);
      }

      const entries = await sitemap();
      const urls = entries.map((e) => e.url);
      assert.ok(urls.some((u) => u.endsWith('/services/service-live')));
      assert.ok(urls.some((u) => u.endsWith('/insights/live-essay')));
      assert.ok(!urls.some((u) => u.endsWith('/services/public-relations'))); // Zero static fallback
    }
  } finally {
    Date.now = origDateNow;
    (globalThis as Record<string, unknown>).setTimeout = origSetTimeout;
    globalThis.fetch = origFetch;
    if (prevInternal !== undefined) envMap.INTERNAL_API_URL = prevInternal;
    else delete envMap.INTERNAL_API_URL;
    if (prevPublic !== undefined) envMap.NEXT_PUBLIC_API_URL = prevPublic;
    else delete envMap.NEXT_PUBLIC_API_URL;
  }

  console.log('FRONTEND_PUBLIC_CMS_CONTRACTS=PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
