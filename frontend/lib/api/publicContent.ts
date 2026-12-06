/**
 * Public Content API Adapter
 *
 * Unified data access for public-facing Next.js views and metadata generators.
 * Queries live published CMS records from Express with bounded timeouts,
 * per-request React cache deduplication, safe URL/data normalization, and
 * explicit state discrimination (`ok`/`found`, `not_found`, `unavailable`).
 * Never resurrects deleted, unpublished, or confidential records from static files.
 */

import { cache } from 'react';
import { ServiceData } from '@/lib/content/services';
import { IndustryData } from '@/lib/content/industries';
import { CaseStudyData } from '@/lib/content/caseStudies';
import { InsightData } from '@/lib/content/insights';
import { MediaMention } from '@/lib/content/mediaMentions';
import { AwardData } from '@/lib/content/awards';
import { TeamMember } from '@/lib/content/team';
import { CareerRole } from '@/lib/content/careers';
import { getApiBaseUrl, resolveApiUrl, ServerApiConfigurationError } from '../api';

const PUBLIC_FETCH_TIMEOUT_MS = 8000;
const AGGREGATE_COLLECTION_DEADLINE_MS = 8000;
const MAX_UPSTREAM_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_PUBLIC_COLLECTION_PAGE_SIZE = 100;
const MAX_PUBLIC_COLLECTION_PAGES = 20;
const MAX_COLLECTION_CONCURRENCY = 4;

export interface PublicApiMeta {
  total?: number;
  page?: number;
  limit?: number;
  totalPages?: number;
}

export type PublicCollectionResult<T> =
  | { status: 'ok'; data: T[]; meta?: PublicApiMeta }
  | { status: 'unavailable' };

export type PublicItemResult<T> =
  | { status: 'found'; data: T }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export interface PublicServiceItem extends ServiceData {
  heroImage?: string;
  featured?: boolean;
  seoTitle?: string;
  seoDescription?: string;
  updatedAtIso?: string;
}

export interface PublicIndustryItem extends IndustryData {
  heroImage?: string;
  caseStudies?: string[];
  seoTitle?: string;
  seoDescription?: string;
  updatedAtIso?: string;
}

export interface PublicInsightItem extends InsightData {
  markdownContent?: string;
  publishedAtIso?: string;
  updatedAtIso?: string;
  coverImage?: string;
  seoTitle?: string;
  seoDescription?: string;
}

export interface PublicNewsItem {
  id: string;
  slug: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  source?: string;
  externalUrl?: string;
  coverImage?: string;
  featured: boolean;
  publishedAt: string;
  publishedAtIso?: string;
}

export interface PublicSettingsData {
  siteName: string;
  siteTagline: string;
  siteDescription?: string;
  contactEmail: string;
  contactPhone: string;
  whatsappNumber?: string;
  businessHours?: string;
  primaryOffice?: string;
  socialLinks: {
    linkedin?: string;
    twitter?: string;
    instagram?: string;
    youtube?: string;
    facebook?: string;
  };
  seoDefaults: {
    title: string;
    description: string;
    ogImage?: string;
  };
  isMaintenanceMode: boolean;
}

export interface PublicOfficeItem {
  id: string;
  name: string;
  city: string;
  state?: string;
  postalCode?: string;
  country: string;
  address: string;
  phone?: string;
  email?: string;
  businessHours?: string;
  mapUrl?: string;
  isHeadquarters: boolean;
  displayOrder: number;
}

export interface PublicClientData {
  name: string;
  slug?: string;
  industry?: string;
  shortDescription?: string;
  approvalStatus?: string;
  logo?: string;
  logoAsset?: string;
}

export interface PublicGalleryItem {
  id: string;
  title: string;
  caption?: string;
  category: string;
  imageUrl: string;
  filename?: string;
  altText?: string;
}

function toIsoDate(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Validates image/media src strings strictly to local `/` paths or `http(s)://` URLs.
 * Rejects control characters, embedded credentials, protocol-relative `//`, and `/\` backslash redirect tricks.
 */
export function sanitizePublicMediaSrc(rawSrc: unknown): string | undefined {
  if (typeof rawSrc !== 'string') return undefined;
  if (/[\u0000-\u001F\u007F]/.test(rawSrc)) return undefined;
  const trimmed = rawSrc.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/')) {
    const pathPart = trimmed.split(/[?#]/)[0] || '';
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || pathPart.includes('\\')) {
      return undefined;
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) {
      return undefined;
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export type PublicMediaTransformPreset = 'card' | 'hero' | 'thumbnail' | 'avatar' | 'original';

const CLOUDINARY_PRESET_SEGMENTS: Record<Exclude<PublicMediaTransformPreset, 'original'>, string> = {
  card: 'f_auto,q_auto:good,c_limit,w_800',
  hero: 'f_auto,q_auto:good,c_limit,w_1600',
  thumbnail: 'f_auto,q_auto:good,c_fill,w_400,h_300',
  avatar: 'f_auto,q_auto:good,c_fill,g_face,w_256,h_256',
};

/**
 * Applies a strictly allowlisted Cloudinary delivery transformation preset when `rawSrc` is
 * a validated HTTPS `res.cloudinary.com` image delivery URL.
 * Local `/` paths and non-Cloudinary URLs are preserved cleanly without modification.
 */
export function getOptimizedPublicMediaUrl(
  rawSrc: unknown,
  preset: PublicMediaTransformPreset = 'original'
): string | undefined {
  const safeSrc = sanitizePublicMediaSrc(rawSrc);
  if (!safeSrc || preset === 'original') {
    return safeSrc;
  }

  try {
    const parsed = new URL(safeSrc);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') {
      return safeSrc;
    }

    const marker = '/image/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) {
      return safeSrc;
    }

    const prefix = parsed.pathname.slice(0, idx + marker.length);
    const rest = parsed.pathname.slice(idx + marker.length);
    if (!rest) {
      return safeSrc;
    }

    // Only inject bounded preset immediately before `v<num>/` or direct asset path when no custom transforms are present
    const segments = rest.split('/').filter(Boolean);
    const first = segments[0] || '';
    const hasExistingTransforms =
      !(/^v\d+$/.test(first)) &&
      first.includes(',') &&
      /[a-z]{1,3}_[^,]+/i.test(first);

    if (hasExistingTransforms) {
      return safeSrc;
    }

    const presetSegment = CLOUDINARY_PRESET_SEGMENTS[preset];
    parsed.pathname = `${prefix}${presetSegment}/${segments.join('/')}`;
    return parsed.toString();
  } catch {
    return safeSrc;
  }
}

/**
 * Validates external outbound anchor links strictly to `http(s)://` URLs.
 */
export function sanitizePublicExternalUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  if (/[\u0000-\u001F\u007F]/.test(rawUrl)) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

type RawFetchOutcome<T> =
  | { ok: true; data: T; meta?: PublicApiMeta }
  | { ok: false; reason: 'not_found' | 'unavailable' };

async function cancelWithBound(cancelFn: () => Promise<unknown>): Promise<void> {
  try {
    await Promise.race([
      cancelFn().catch(() => undefined),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 50);
      }),
    ]);
  } catch {
    // Cleanup failures must never override original error classification
  }
}

async function cancelResponseBodySafely(res: Response): Promise<void> {
  if (res.body && !res.body.locked) {
    await cancelWithBound(() => res.body!.cancel());
  }
}

async function cancelReaderSafely(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await cancelWithBound(() => reader.cancel());
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already-released lock
    }
  }
}

/**
 * Reads upstream UTF-8 response body incrementally using native ReadableStream,
 * counting exact Uint8Array bytes and cancelling immediately if MAX_UPSTREAM_RESPONSE_BYTES is exceeded.
 */
async function readBoundedUtf8Body(res: Response, maxBytes: number): Promise<string | null> {
  const rawContentLength = res.headers.get('content-length');
  if (rawContentLength !== null) {
    const trimmedLen = rawContentLength.trim();
    if (!/^\d+$/.test(trimmedLen)) {
      await cancelResponseBodySafely(res);
      return null;
    }
    const declaredBytes = Number(trimmedLen);
    if (!Number.isSafeInteger(declaredBytes) || declaredBytes > maxBytes) {
      await cancelResponseBodySafely(res);
      return null;
    }
  }

  if (!res.body) {
    return null;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const textParts: string[] = [];
  let totalBytes = 0;
  let exceededOrFailed = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          exceededOrFailed = true;
          await cancelReaderSafely(reader);
          return null;
        }
        textParts.push(decoder.decode(value, { stream: true }));
      }
    }
    textParts.push(decoder.decode());
    return textParts.join('');
  } catch {
    exceededOrFailed = true;
    await cancelReaderSafely(reader);
    return null;
  } finally {
    if (!exceededOrFailed) {
      try {
        reader.releaseLock();
      } catch {
        // Already released
      }
    }
  }
}

async function fetchPublicEndpointDirect(
  endpoint: string,
  timeoutMs = PUBLIC_FETCH_TIMEOUT_MS,
  externalSignal?: AbortSignal,
  cacheMode: 'no-store' | 'revalidate' = 'no-store'
): Promise<RawFetchOutcome<unknown>> {
  if (timeoutMs <= 0 || externalSignal?.aborted) {
    return { ok: false, reason: 'unavailable' };
  }

  // Resolve and validate server API origin outside the network try/catch so missing/invalid
  // required production configuration fails loudly instead of silently rendering empty CMS states.
  const requestUrl = resolveApiUrl(getApiBaseUrl(), endpoint);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const fetchOptions: RequestInit & { next?: { revalidate: number } } =
      cacheMode === 'revalidate'
        ? { next: { revalidate: 30 } }
        : { cache: 'no-store' };

    const res = await fetch(requestUrl, {
      ...fetchOptions,
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
    });

    if (res.status === 404) {
      await cancelResponseBodySafely(res);
      return { ok: false, reason: 'not_found' };
    }

    if (!res.ok) {
      await cancelResponseBodySafely(res);
      return { ok: false, reason: 'unavailable' };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isAcceptableType =
      !contentType ||
      contentType.includes('application/json') ||
      contentType.includes('application/problem+json') ||
      contentType.includes('text/plain');
    if (contentType.includes('text/html') || !isAcceptableType) {
      await cancelResponseBodySafely(res);
      return { ok: false, reason: 'unavailable' };
    }

    const rawText = await readBoundedUtf8Body(res, MAX_UPSTREAM_RESPONSE_BYTES);
    if (rawText === null) {
      return { ok: false, reason: 'unavailable' };
    }

    let body: unknown = null;
    try {
      body = JSON.parse(rawText);
    } catch {
      return { ok: false, reason: 'unavailable' };
    }

    if (
      !body ||
      typeof body !== 'object' ||
      (body as Record<string, unknown>).success !== true ||
      !('data' in body)
    ) {
      return { ok: false, reason: 'unavailable' };
    }

    const parsedBody = body as { data: unknown; meta?: Record<string, unknown> };
    const rawMeta =
      parsedBody.meta && typeof parsedBody.meta === 'object' ? parsedBody.meta : undefined;

    const meta: PublicApiMeta | undefined = rawMeta
      ? {
          total: typeof rawMeta.total === 'number' ? rawMeta.total : NaN,
          page: typeof rawMeta.page === 'number' ? rawMeta.page : NaN,
          limit: typeof rawMeta.limit === 'number' ? rawMeta.limit : NaN,
          totalPages: typeof rawMeta.totalPages === 'number' ? rawMeta.totalPages : NaN,
        }
      : undefined;

    return { ok: true, data: parsedBody.data, meta };
  } catch {
    return { ok: false, reason: 'unavailable' };
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

const fetchPublicEndpointCached = cache(
  async (endpoint: string): Promise<RawFetchOutcome<unknown>> =>
    fetchPublicEndpointDirect(endpoint, PUBLIC_FETCH_TIMEOUT_MS)
);

const fetchPublicEndpointRevalidated = cache(
  async (endpoint: string): Promise<RawFetchOutcome<unknown>> =>
    fetchPublicEndpointDirect(endpoint, PUBLIC_FETCH_TIMEOUT_MS, undefined, 'revalidate')
);

async function fetchPublicCollection<T>(
  endpoint: string,
  mapItem: (raw: any) => T | null
): Promise<PublicCollectionResult<T>> {
  const outcome = await fetchPublicEndpointCached(endpoint);
  if (!outcome.ok) {
    return { status: 'unavailable' };
  }
  if (!Array.isArray(outcome.data)) {
    return { status: 'unavailable' };
  }
  const mapped = outcome.data.map(mapItem).filter((item): item is T => item !== null);
  if (outcome.data.length > 0 && mapped.length === 0) {
    return { status: 'unavailable' };
  }
  return { status: 'ok', data: mapped, meta: outcome.meta };
}

interface ValidatedPaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function validatePageMeta(
  meta: PublicApiMeta | undefined,
  expectedPage: number,
  expectedLimit: number,
  receivedCount: number
): ValidatedPaginationMeta | null {
  if (!meta) return null;
  const { total, page, limit, totalPages } = meta;

  if (
    typeof total !== 'number' ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    typeof limit !== 'number' ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_PUBLIC_COLLECTION_PAGE_SIZE ||
    limit !== expectedLimit ||
    typeof page !== 'number' ||
    !Number.isSafeInteger(page) ||
    page !== expectedPage ||
    typeof totalPages !== 'number' ||
    !Number.isSafeInteger(totalPages) ||
    totalPages < 0
  ) {
    return null;
  }

  const expectedTotalPages = total === 0 ? 0 : Math.ceil(total / limit);
  if (totalPages !== expectedTotalPages) {
    return null;
  }

  if (total === 0 && receivedCount > 0) {
    return null;
  }

  if (expectedPage < totalPages && receivedCount === 0) {
    return null;
  }

  return { total, page, limit, totalPages };
}

function extractRawRecordIdentity(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, unknown>;
  if (typeof obj._id === 'string' && obj._id.trim()) {
    return `id:${obj._id.trim()}`;
  }
  if (typeof obj.slug === 'string' && obj.slug.trim()) {
    return `slug:${obj.slug.trim().toLowerCase()}`;
  }
  return null;
}

const fetchAllRawPublicPagesCached = cache(
  async (
    basePathWithoutPage: string,
    pageLimit = MAX_PUBLIC_COLLECTION_PAGE_SIZE
  ): Promise<RawFetchOutcome<unknown[]>> => {
    const safeLimit = Math.min(Math.max(1, pageLimit), MAX_PUBLIC_COLLECTION_PAGE_SIZE);
    const separator = basePathWithoutPage.includes('?') ? '&' : '?';
    const startedAt = Date.now();
    const aggregateController = new AbortController();
    const deadlineTimer = setTimeout(
      () => aggregateController.abort(),
      AGGREGATE_COLLECTION_DEADLINE_MS
    );

    try {
      const firstPage = await fetchPublicEndpointDirect(
        `${basePathWithoutPage}${separator}limit=${safeLimit}&page=1`,
        AGGREGATE_COLLECTION_DEADLINE_MS,
        aggregateController.signal
      );

      if (!firstPage.ok || !Array.isArray(firstPage.data)) {
        return { ok: false, reason: 'unavailable' };
      }

      const firstMeta = validatePageMeta(firstPage.meta, 1, safeLimit, firstPage.data.length);
      if (!firstMeta) {
        return { ok: false, reason: 'unavailable' };
      }

      if (firstMeta.total === 0 || firstMeta.totalPages === 0) {
        return { ok: true, data: [], meta: firstMeta };
      }

      if (firstMeta.totalPages > MAX_PUBLIC_COLLECTION_PAGES) {
        // eslint-disable-next-line no-console
        console.warn(
          `[publicContent] Collection '${basePathWithoutPage}' exceeded capacity (${firstMeta.totalPages} pages > ${MAX_PUBLIC_COLLECTION_PAGES} max)`
        );
        return { ok: false, reason: 'unavailable' };
      }

      const allRawItems: unknown[] = [];
      const seenIdentities = new Set<string>();

      for (const item of firstPage.data) {
        const identity = extractRawRecordIdentity(item);
        if (identity) {
          if (seenIdentities.has(identity)) {
            return { ok: false, reason: 'unavailable' };
          }
          seenIdentities.add(identity);
        }
        allRawItems.push(item);
      }

      for (
        let startPage = 2;
        startPage <= firstMeta.totalPages;
        startPage += MAX_COLLECTION_CONCURRENCY
      ) {
        const elapsed = Date.now() - startedAt;
        const remainingMs = AGGREGATE_COLLECTION_DEADLINE_MS - elapsed;
        if (remainingMs <= 0 || aggregateController.signal.aborted) {
          aggregateController.abort();
          return { ok: false, reason: 'unavailable' };
        }

        const batchPages: number[] = [];
        for (
          let p = startPage;
          p < startPage + MAX_COLLECTION_CONCURRENCY && p <= firstMeta.totalPages;
          p++
        ) {
          batchPages.push(p);
        }

        const batchResults = await Promise.all(
          batchPages.map(async (pageNum) => ({
            pageNum,
            outcome: await fetchPublicEndpointDirect(
              `${basePathWithoutPage}${separator}limit=${safeLimit}&page=${pageNum}`,
              remainingMs,
              aggregateController.signal
            ),
          }))
        );

        for (const { pageNum, outcome } of batchResults) {
          if (!outcome.ok || !Array.isArray(outcome.data)) {
            aggregateController.abort();
            return { ok: false, reason: 'unavailable' };
          }
          const pageMeta = validatePageMeta(outcome.meta, pageNum, safeLimit, outcome.data.length);
          if (
            !pageMeta ||
            pageMeta.total !== firstMeta.total ||
            pageMeta.totalPages !== firstMeta.totalPages
          ) {
            aggregateController.abort();
            return { ok: false, reason: 'unavailable' };
          }

          for (const item of outcome.data) {
            const identity = extractRawRecordIdentity(item);
            if (identity) {
              if (seenIdentities.has(identity)) {
                aggregateController.abort();
                return { ok: false, reason: 'unavailable' };
              }
              seenIdentities.add(identity);
            }
            allRawItems.push(item);
          }
        }
      }

      return { ok: true, data: allRawItems, meta: firstMeta };
    } catch (err) {
      aggregateController.abort();
      if (err instanceof ServerApiConfigurationError) {
        throw err;
      }
      return { ok: false, reason: 'unavailable' };
    } finally {
      clearTimeout(deadlineTimer);
    }
  }
);

/**
 * Retrieves all published pages for complete catalog, lookup, category-count, and sitemap accuracy,
 * with strict metadata validation, bounded streaming, deduplication, and aggregate 8s deadline.
 */
async function fetchAllPublicPages<T>(
  basePathWithoutPage: string,
  mapItem: (raw: any) => T | null,
  pageLimit = MAX_PUBLIC_COLLECTION_PAGE_SIZE
): Promise<PublicCollectionResult<T>> {
  const rawOutcome = await fetchAllRawPublicPagesCached(basePathWithoutPage, pageLimit);
  if (!rawOutcome.ok) {
    return { status: 'unavailable' };
  }
  const mapped = rawOutcome.data.map(mapItem).filter((item): item is T => item !== null);
  if (rawOutcome.data.length > 0 && mapped.length === 0) {
    return { status: 'unavailable' };
  }
  return { status: 'ok', data: mapped, meta: rawOutcome.meta };
}

async function fetchPublicDetail<T>(
  endpoint: string,
  mapItem: (raw: any) => T | null
): Promise<PublicItemResult<T>> {
  const outcome = await fetchPublicEndpointCached(endpoint);
  if (!outcome.ok) {
    return { status: outcome.reason === 'not_found' ? 'not_found' : 'unavailable' };
  }
  if (!outcome.data || typeof outcome.data !== 'object' || Array.isArray(outcome.data)) {
    return { status: 'unavailable' };
  }
  const mapped = mapItem(outcome.data);
  if (!mapped) {
    return { status: 'unavailable' };
  }
  return { status: 'found', data: mapped };
}

/* -------------------------------------------------------------------------- */
/*                                  Mappers                                   */
/* -------------------------------------------------------------------------- */

function hasHiddenStatus(item: any): boolean {
  return Boolean(item && 'status' in item && item.status !== undefined && item.status !== 'published');
}

function mapService(item: any): PublicServiceItem | null {
  if (!item || typeof item.slug !== 'string' || typeof item.name !== 'string') return null;
  if (hasHiddenStatus(item)) return null;
  return {
    slug: item.slug,
    name: item.name,
    category: typeof item.category === 'string' && item.category.trim() ? item.category : 'Advisory Practice',
    tagline:
      typeof item.tagline === 'string' && item.tagline.trim()
        ? item.tagline.trim()
        : typeof item.shortDescription === 'string'
        ? item.shortDescription
        : '',
    shortDescription: typeof item.shortDescription === 'string' ? item.shortDescription : '',
    fullDescription:
      typeof item.description === 'string' && item.description.trim()
        ? item.description
        : typeof item.shortDescription === 'string'
        ? item.shortDescription
        : '',
    capabilities: Array.isArray(item.capabilities)
      ? item.capabilities.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    process: Array.isArray(item.process)
      ? item.process
          .filter((p: any) => p && typeof p.title === 'string')
          .map((p: any, idx: number) => ({
            step: String(p.step ?? idx + 1).padStart(2, '0'),
            title: p.title,
            description: typeof p.description === 'string' ? p.description : '',
          }))
      : [],
    relatedIndustries: Array.isArray(item.relatedIndustries)
      ? item.relatedIndustries.filter((r: unknown): r is string => typeof r === 'string' && r.trim().length > 0)
      : [],
    badge: item.featured ? 'Featured Practice' : undefined,
    featured: Boolean(item.featured),
    heroImage: getOptimizedPublicMediaUrl(item.heroImage, 'hero'),
    seoTitle: typeof item.seoTitle === 'string' && item.seoTitle.trim() ? item.seoTitle.trim() : undefined,
    seoDescription:
      typeof item.seoDescription === 'string' && item.seoDescription.trim()
        ? item.seoDescription.trim()
        : undefined,
    updatedAtIso: toIsoDate(item.updatedAt),
  };
}

function mapIndustry(item: any): PublicIndustryItem | null {
  if (!item || typeof item.slug !== 'string' || typeof item.name !== 'string') return null;
  if (hasHiddenStatus(item)) return null;
  const description = typeof item.description === 'string' ? item.description : '';
  return {
    slug: item.slug,
    name: item.name,
    sectorTag: typeof item.sectorTag === 'string' && item.sectorTag.trim() ? item.sectorTag : 'Industry Sector',
    heroExcerpt:
      typeof item.heroExcerpt === 'string' && item.heroExcerpt.trim()
        ? item.heroExcerpt.trim()
        : description.length > 180
        ? `${description.slice(0, 177).trim()}...`
        : description,
    overview: description,
    keyChallenges: Array.isArray(item.keyChallenges)
      ? item.keyChallenges.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    strategicApproach:
      typeof item.strategicApproach === 'string' && item.strategicApproach.trim()
        ? item.strategicApproach
        : description,
    relevantServices: Array.isArray(item.relatedServices)
      ? item.relatedServices.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
      : [],
    caseStudies: Array.isArray(item.caseStudies)
      ? item.caseStudies.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    featured: Boolean(item.featured),
    heroImage: getOptimizedPublicMediaUrl(item.heroImage, 'hero'),
    seoTitle: typeof item.seoTitle === 'string' && item.seoTitle.trim() ? item.seoTitle.trim() : undefined,
    seoDescription:
      typeof item.seoDescription === 'string' && item.seoDescription.trim()
        ? item.seoDescription.trim()
        : undefined,
    updatedAtIso: toIsoDate(item.updatedAt),
  };
}

function mapInsight(item: any): PublicInsightItem | null {
  if (!item || typeof item.slug !== 'string' || typeof item.title !== 'string') return null;
  if (hasHiddenStatus(item)) return null;
  const rawContent = typeof item.content === 'string' ? item.content : '';
  const wordCount = rawContent.split(/\s+/).filter(Boolean).length;
  const readMinutes = Math.max(1, Math.round(wordCount / 220) || 1);
  const publishedDateObj = item.publishedAt ? new Date(item.publishedAt) : null;
  const validPublishedDate =
    publishedDateObj && !Number.isNaN(publishedDateObj.getTime()) ? publishedDateObj : null;

  return {
    slug: item.slug,
    title: item.title,
    subtitle: typeof item.subtitle === 'string' ? item.subtitle : '',
    category: typeof item.category === 'string' && item.category.trim() ? item.category : 'Strategic Perspective',
    author: typeof item.author?.name === 'string' && item.author.name.trim() ? item.author.name : 'Editorial Advisory Desk',
    authorRole:
      typeof item.author?.role === 'string' && item.author.role.trim()
        ? item.author.role
        : 'Senior Strategic Advisory',
    publishedDate: validPublishedDate
      ? validPublishedDate.toLocaleDateString('en-US', {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })
      : 'Recent',
    publishedAtIso: validPublishedDate ? validPublishedDate.toISOString() : undefined,
    updatedAtIso: toIsoDate(item.updatedAt),
    readTime: `${readMinutes} min read`,
    summary: typeof item.excerpt === 'string' ? item.excerpt : '',
    pullQuote: typeof item.pullQuote === 'string' && item.pullQuote.trim() ? item.pullQuote.trim() : undefined,
    markdownContent: rawContent,
    content: [
      {
        heading: 'Strategic Assessment',
        paragraphs: rawContent ? rawContent.split(/\n{2,}/).filter(Boolean) : [],
      },
    ],
    tags: Array.isArray(item.tags)
      ? item.tags.filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
      : [],
    featured: Boolean(item.featured),
    coverImage: getOptimizedPublicMediaUrl(item.coverImage, 'hero'),
    seoTitle: typeof item.seoTitle === 'string' && item.seoTitle.trim() ? item.seoTitle.trim() : undefined,
    seoDescription:
      typeof item.seoDescription === 'string' && item.seoDescription.trim()
        ? item.seoDescription.trim()
        : undefined,
  };
}

function mapNewsItem(item: any): PublicNewsItem | null {
  if (!item || typeof item.slug !== 'string' || typeof item.title !== 'string') return null;
  if (hasHiddenStatus(item)) return null;
  const publishedObj = item.publishedAt ? new Date(item.publishedAt) : null;
  const validDate = publishedObj && !Number.isNaN(publishedObj.getTime()) ? publishedObj : null;
  if (validDate && validDate.getTime() > Date.now()) {
    return null;
  }
  return {
    id: String(item._id || item.slug),
    slug: item.slug,
    title: item.title,
    summary: typeof item.summary === 'string' ? item.summary : '',
    content: typeof item.content === 'string' ? item.content : '',
    category: typeof item.category === 'string' && item.category.trim() ? item.category : 'Announcement',
    source: typeof item.source === 'string' && item.source.trim() ? item.source : undefined,
    externalUrl: sanitizePublicExternalUrl(item.externalUrl),
    coverImage: getOptimizedPublicMediaUrl(item.coverImage, 'hero'),
    featured: Boolean(item.featured),
    publishedAt: validDate
      ? validDate.toLocaleDateString('en-US', {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })
      : 'Recent',
    publishedAtIso: validDate ? validDate.toISOString() : undefined,
  };
}

function mapCaseStudy(item: any): CaseStudyData | null {
  if (!item || typeof item.slug !== 'string' || typeof item.title !== 'string') return null;
  return {
    slug: item.slug,
    title: item.title,
    clientIndustry: typeof item.industry === 'string' && item.industry.trim() ? item.industry : 'Enterprise',
    engagementType:
      typeof item.engagementType === 'string' && item.engagementType.trim()
        ? item.engagementType
        : 'Strategic Communications',
    summary: typeof item.summary === 'string' ? item.summary : '',
    challenge: typeof item.challenge === 'string' ? item.challenge : '',
    strategy: typeof item.strategy === 'string' ? item.strategy : '',
    execution: typeof item.execution === 'string' ? item.execution : '',
    outcome: typeof item.results === 'string' ? item.results : '',
    metrics: Array.isArray(item.metrics)
      ? item.metrics
          .map((m: any) => ({
            label: typeof m?.label === 'string' ? m.label : '',
            value: typeof m?.value === 'string' ? m.value : '',
          }))
          .filter((m: { label: string; value: string }) => m.label || m.value)
      : [],
    featured: Boolean(item.featured),
    coverImage: getOptimizedPublicMediaUrl(item.coverImage, 'hero'),
  };
}

function mapClient(item: any): PublicClientData | null {
  if (!item || typeof item.name !== 'string') return null;
  if (hasHiddenStatus(item)) return null;
  if (item.approvalStatus !== 'APPROVED') return null;
  return {
    name: item.name,
    slug: typeof item.slug === 'string' ? item.slug : undefined,
    industry: typeof item.industry === 'string' ? item.industry : undefined,
    shortDescription: typeof item.shortDescription === 'string' ? item.shortDescription : '',
    approvalStatus: 'APPROVED',
    logo: sanitizePublicMediaSrc(item.logo),
    logoAsset: sanitizePublicMediaSrc(item.logoAsset),
  };
}

function mapMediaMention(item: any): MediaMention | null {
  if (!item || typeof item.title !== 'string') return null;
  return {
    id: String(item._id || item.title),
    publication: typeof item.publication === 'string' ? item.publication : '',
    headline: item.title,
    date: typeof item.date === 'string' ? item.date : '',
    category: typeof item.type === 'string' ? item.type : 'Media Coverage',
    quoteExcerpt: typeof item.excerpt === 'string' ? item.excerpt : '',
    urlPlaceholder: sanitizePublicExternalUrl(item.url) || '',
  };
}

function mapAward(item: any): AwardData | null {
  if (!item || typeof item.name !== 'string') return null;
  return {
    id: String(item._id || item.name),
    name: item.name,
    organization: typeof item.organization === 'string' ? item.organization : '',
    year: String(item.year ?? ''),
    category: typeof item.category === 'string' ? item.category : '',
    description: typeof item.description === 'string' ? item.description : '',
  };
}

function mapTeamMember(item: any): TeamMember | null {
  if (!item || typeof item.name !== 'string') return null;
  return {
    id: String(item._id || item.slug || item.name),
    name: item.name,
    designation: typeof item.designation === 'string' ? item.designation : '',
    practiceArea:
      Array.isArray(item.expertise) && typeof item.expertise[0] === 'string'
        ? item.expertise[0]
        : 'Leadership Advisory',
    bio: typeof item.bio === 'string' ? item.bio : '',
    expertise: Array.isArray(item.expertise)
      ? item.expertise.filter((e: unknown): e is string => typeof e === 'string' && e.trim().length > 0)
      : [],
  };
}

function mapCareer(item: any): CareerRole | null {
  if (!item || typeof item.slug !== 'string' || typeof item.title !== 'string') return null;
  if (hasHiddenStatus(item)) return null;
  return {
    slug: item.slug,
    title: item.title,
    department: typeof item.department === 'string' ? item.department : '',
    location: typeof item.location === 'string' ? item.location : '',
    employmentType: typeof item.employmentType === 'string' ? item.employmentType : 'Full-time',
    experience: typeof item.experience === 'string' ? item.experience : '',
    description: typeof item.description === 'string' ? item.description : '',
    responsibilities: Array.isArray(item.responsibilities)
      ? item.responsibilities.filter((r: unknown): r is string => typeof r === 'string' && r.trim().length > 0)
      : [],
    requirements: Array.isArray(item.requirements)
      ? item.requirements.filter((r: unknown): r is string => typeof r === 'string' && r.trim().length > 0)
      : [],
    niceToHave: [],
  };
}

function mapGalleryItem(item: any): PublicGalleryItem | null {
  const safeImageUrl = getOptimizedPublicMediaUrl(item?.imageUrl, 'hero');
  if (!item || typeof item.title !== 'string' || !safeImageUrl) return null;
  return {
    id: String(item._id || item.title),
    title: item.title,
    caption: typeof item.caption === 'string' ? item.caption : undefined,
    category: typeof item.category === 'string' ? item.category : 'Media Coverage',
    imageUrl: safeImageUrl,
    filename: typeof item.filename === 'string' ? item.filename : undefined,
    altText: typeof item.altText === 'string' ? item.altText : undefined,
  };
}

/* -------------------------------------------------------------------------- */
/*                         Services Public Consumers                          */
/* -------------------------------------------------------------------------- */

export async function getPublicServicesState(): Promise<PublicCollectionResult<PublicServiceItem>> {
  return fetchAllPublicPages('/services', mapService);
}

export async function getPublicServices(): Promise<PublicServiceItem[]> {
  const res = await getPublicServicesState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicServiceBySlugState(slug: string): Promise<PublicItemResult<PublicServiceItem>> {
  return fetchPublicDetail(`/services/${encodeURIComponent(slug)}`, mapService);
}

export async function getPublicServiceBySlug(slug: string): Promise<ServiceData | null> {
  const res = await getPublicServiceBySlugState(slug);
  return res.status === 'found' ? res.data : null;
}

/* -------------------------------------------------------------------------- */
/*                        Industries Public Consumers                         */
/* -------------------------------------------------------------------------- */

export async function getPublicIndustriesState(): Promise<PublicCollectionResult<PublicIndustryItem>> {
  return fetchAllPublicPages('/industries', mapIndustry);
}

export async function getPublicIndustries(): Promise<PublicIndustryItem[]> {
  const res = await getPublicIndustriesState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicIndustryBySlugState(slug: string): Promise<PublicItemResult<PublicIndustryItem>> {
  return fetchPublicDetail(`/industries/${encodeURIComponent(slug)}`, mapIndustry);
}

export async function getPublicIndustryBySlug(slug: string): Promise<IndustryData | null> {
  const res = await getPublicIndustryBySlugState(slug);
  return res.status === 'found' ? res.data : null;
}

/* -------------------------------------------------------------------------- */
/*                     Insights & Blogs Public Consumers                      */
/* -------------------------------------------------------------------------- */

export async function getPublicInsightsState(params?: {
  limit?: number;
  page?: number;
  category?: string;
  search?: string;
}): Promise<PublicCollectionResult<PublicInsightItem>> {
  const baseQs = new URLSearchParams();
  if (params?.category && params.category !== 'all') baseQs.set('category', params.category);
  if (params?.search?.trim()) baseQs.set('search', params.search.trim());

  if (params?.limit !== undefined || params?.page !== undefined) {
    const qs = new URLSearchParams(baseQs);
    qs.set('limit', String(params.limit ?? 100));
    if (params.page) qs.set('page', String(params.page));
    return fetchPublicCollection(`/blogs?${qs.toString()}`, mapInsight);
  }

  const basePath = baseQs.toString() ? `/blogs?${baseQs.toString()}` : '/blogs';
  return fetchAllPublicPages(basePath, mapInsight);
}

export async function getPublicInsights(): Promise<PublicInsightItem[]> {
  const res = await getPublicInsightsState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicInsightBySlugState(slug: string): Promise<PublicItemResult<PublicInsightItem>> {
  return fetchPublicDetail(`/blogs/${encodeURIComponent(slug)}`, mapInsight);
}

export async function getPublicInsightBySlug(slug: string): Promise<InsightData | null> {
  const res = await getPublicInsightBySlugState(slug);
  return res.status === 'found' ? res.data : null;
}

export function computePublishedCategoryCounts(
  articles: Array<{ category: string }>
): Array<{ id: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of articles) {
    const cat = item.category?.trim();
    if (!cat) continue;
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return [
    { id: 'all', label: 'All Perspectives', count: articles.length },
    ...Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cat, count]) => ({ id: cat, label: cat, count })),
  ];
}

/* -------------------------------------------------------------------------- */
/*                             News Public Consumers                          */
/* -------------------------------------------------------------------------- */

export async function getPublicNewsState(params?: {
  limit?: number;
  page?: number;
}): Promise<PublicCollectionResult<PublicNewsItem>> {
  if (params?.limit !== undefined || params?.page !== undefined) {
    const limit = params.limit ?? 50;
    const page = params.page ?? 1;
    return fetchPublicCollection(`/news?limit=${limit}&page=${page}`, mapNewsItem);
  }
  return fetchAllPublicPages('/news', mapNewsItem);
}

export async function getPublicNews(): Promise<PublicNewsItem[]> {
  const res = await getPublicNewsState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicNewsBySlugState(slug: string): Promise<PublicItemResult<PublicNewsItem>> {
  return fetchPublicDetail(`/news/${encodeURIComponent(slug)}`, mapNewsItem);
}

/* -------------------------------------------------------------------------- */
/*                       Case Studies Public Consumers                        */
/* -------------------------------------------------------------------------- */

export async function getPublicCaseStudiesState(): Promise<PublicCollectionResult<CaseStudyData>> {
  return fetchAllPublicPages('/case-studies', mapCaseStudy);
}

export async function getPublicCaseStudies(): Promise<CaseStudyData[]> {
  const res = await getPublicCaseStudiesState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicCaseStudyBySlugState(slug: string): Promise<PublicItemResult<CaseStudyData>> {
  return fetchPublicDetail(`/case-studies/${encodeURIComponent(slug)}`, mapCaseStudy);
}

export async function getPublicCaseStudyBySlug(slug: string): Promise<CaseStudyData | null> {
  const res = await getPublicCaseStudyBySlugState(slug);
  return res.status === 'found' ? res.data : null;
}

/* -------------------------------------------------------------------------- */
/*                         Clients Public Consumers                           */
/* -------------------------------------------------------------------------- */

export async function getPublicClientsState(): Promise<PublicCollectionResult<PublicClientData>> {
  return fetchAllPublicPages('/clients', mapClient);
}

export async function getPublicClients(): Promise<PublicClientData[]> {
  const res = await getPublicClientsState();
  return res.status === 'ok' ? res.data : [];
}

/* -------------------------------------------------------------------------- */
/*                   Media Mentions, Awards, Team, Gallery                    */
/* -------------------------------------------------------------------------- */

export async function getPublicMediaMentionsState(): Promise<PublicCollectionResult<MediaMention>> {
  return fetchAllPublicPages('/media-mentions', mapMediaMention);
}

export async function getPublicMediaMentions(): Promise<MediaMention[]> {
  const res = await getPublicMediaMentionsState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicAwardsState(): Promise<PublicCollectionResult<AwardData>> {
  return fetchAllPublicPages('/awards', mapAward);
}

export async function getPublicAwards(): Promise<AwardData[]> {
  const res = await getPublicAwardsState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicTeamMembersState(): Promise<PublicCollectionResult<TeamMember>> {
  return fetchAllPublicPages('/team', mapTeamMember);
}

export async function getPublicTeamMembers(): Promise<TeamMember[]> {
  const res = await getPublicTeamMembersState();
  return res.status === 'ok' ? res.data : [];
}

export async function getPublicGalleryItemsState(): Promise<PublicCollectionResult<PublicGalleryItem>> {
  return fetchAllPublicPages('/gallery', mapGalleryItem);
}

export async function getPublicGalleryItems(): Promise<PublicGalleryItem[]> {
  const res = await getPublicGalleryItemsState();
  return res.status === 'ok' ? res.data : [];
}

/* -------------------------------------------------------------------------- */
/*                        Careers (Phase 2D Contract)                         */
/* -------------------------------------------------------------------------- */

export async function getPublicCareersState(): Promise<PublicCollectionResult<CareerRole>> {
  return fetchAllPublicPages('/careers', mapCareer);
}

export async function getPublicCareers(): Promise<CareerRole[]> {
  const res = await getPublicCareersState();
  return res.status === 'ok' ? res.data : [];
}

export type PublicCareerLookupResult =
  | { status: 'found'; role: CareerRole; applicationsAvailable: boolean }
  | { status: 'not_found' }
  | { status: 'unavailable' };

export async function getPublicCareerBySlugState(slug: string): Promise<PublicCareerLookupResult> {
  const outcome = await fetchPublicEndpointCached(`/careers/${encodeURIComponent(slug)}`);
  if (!outcome.ok) {
    return { status: outcome.reason === 'not_found' ? 'not_found' : 'unavailable' };
  }
  if (!outcome.data || typeof outcome.data !== 'object' || Array.isArray(outcome.data)) {
    return { status: 'unavailable' };
  }
  const raw = outcome.data as Record<string, unknown>;
  const mapped = mapCareer(raw);
  if (!mapped) {
    return { status: 'unavailable' };
  }
  return {
    status: 'found',
    applicationsAvailable:
      typeof raw.applicationsAvailable === 'boolean' ? raw.applicationsAvailable : true,
    role: mapped,
  };
}

export async function getPublicCareerBySlug(slug: string): Promise<CareerRole | null> {
  const result = await getPublicCareerBySlugState(slug);
  return result.status === 'found' ? result.role : null;
}

/* -------------------------------------------------------------------------- */
/*                  Website Settings & Offices (Phase 2G)                     */
/* -------------------------------------------------------------------------- */

function mapPublicSettings(raw: unknown): PublicSettingsData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const siteName = typeof obj.siteName === 'string' && obj.siteName.trim() ? obj.siteName.trim() : null;
  const contactEmail =
    typeof obj.contactEmail === 'string' && obj.contactEmail.trim() ? obj.contactEmail.trim() : null;
  const contactPhone =
    typeof obj.contactPhone === 'string' && obj.contactPhone.trim() ? obj.contactPhone.trim() : null;
  if (!siteName || !contactEmail || !contactPhone) {
    return null;
  }

  const rawSocial =
    obj.socialLinks && typeof obj.socialLinks === 'object' && !Array.isArray(obj.socialLinks)
      ? (obj.socialLinks as Record<string, unknown>)
      : {};
  const rawSeo =
    obj.seoDefaults && typeof obj.seoDefaults === 'object' && !Array.isArray(obj.seoDefaults)
      ? (obj.seoDefaults as Record<string, unknown>)
      : {};

  const optStr = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

  return {
    siteName,
    siteTagline:
      optStr(obj.siteTagline) || 'Strategic Communication. Lasting Impact.',
    siteDescription: optStr(obj.siteDescription),
    contactEmail,
    contactPhone,
    whatsappNumber: optStr(obj.whatsappNumber),
    businessHours: optStr(obj.businessHours),
    primaryOffice: optStr(obj.primaryOffice),
    socialLinks: {
      linkedin: sanitizePublicExternalUrl(rawSocial.linkedin),
      twitter: sanitizePublicExternalUrl(rawSocial.twitter),
      instagram: sanitizePublicExternalUrl(rawSocial.instagram),
      youtube: sanitizePublicExternalUrl(rawSocial.youtube),
      facebook: sanitizePublicExternalUrl(rawSocial.facebook),
    },
    seoDefaults: {
      title:
        optStr(rawSeo.title) ||
        `${siteName} — ${optStr(obj.siteTagline) || 'Strategic Communication. Lasting Impact.'}`,
      description:
        optStr(rawSeo.description) ||
        'Strategic communications and public relations consultancy.',
      ogImage: getOptimizedPublicMediaUrl(rawSeo.ogImage, 'hero'),
    },
    isMaintenanceMode: Boolean(obj.isMaintenanceMode),
  };
}

function mapPublicOffice(raw: any): PublicOfficeItem | null {
  if (!raw || typeof raw.name !== 'string' || typeof raw.city !== 'string' || typeof raw.address !== 'string') {
    return null;
  }
  if (hasHiddenStatus(raw)) return null;
  const opt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return {
    id: String(raw._id || `${raw.name}-${raw.city}`),
    name: raw.name.trim(),
    city: raw.city.trim(),
    state: opt(raw.state),
    postalCode: opt(raw.postalCode),
    country: typeof raw.country === 'string' && raw.country.trim() ? raw.country.trim() : 'India',
    address: raw.address.trim(),
    phone: opt(raw.phone),
    email: opt(raw.email),
    businessHours: opt(raw.businessHours),
    mapUrl: sanitizePublicExternalUrl(raw.mapUrl),
    isHeadquarters: Boolean(raw.isHeadquarters),
    displayOrder: typeof raw.displayOrder === 'number' ? raw.displayOrder : 0,
  };
}

export async function getPublicSettingsState(): Promise<PublicItemResult<PublicSettingsData>> {
  const outcome = await fetchPublicEndpointCached('/settings');
  if (!outcome.ok) {
    return { status: 'unavailable' };
  }
  const mapped = mapPublicSettings(outcome.data);
  return mapped ? { status: 'found', data: mapped } : { status: 'unavailable' };
}

export async function getPublicSettingsForLayout(): Promise<PublicItemResult<PublicSettingsData>> {
  const outcome = await fetchPublicEndpointRevalidated('/settings');
  if (!outcome.ok) {
    return { status: 'unavailable' };
  }
  const mapped = mapPublicSettings(outcome.data);
  return mapped ? { status: 'found', data: mapped } : { status: 'unavailable' };
}

export async function getPublicOfficesState(): Promise<PublicCollectionResult<PublicOfficeItem>> {
  return fetchPublicCollection('/offices', mapPublicOffice);
}
